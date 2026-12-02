import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { resetDbHandle } from "@/lib/db";
import {
  applyProseDiffDecisions,
  computeProseDiff,
  computeWritingMetrics,
} from "@/lib/prose-diff";
import { buildEditorBackdropHtml, findMatchesInText } from "@/lib/editor-backdrop";
import { buildCleanHtmlDocument, buildDocxBuffer, htmlToMarkdown } from "@/lib/export-doc";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as workspacesGet } from "@/app/api/workspaces/route";
import { POST as notesPost } from "@/app/api/notes/route";
import { POST as aiRewritePost } from "@/app/api/ai/rewrite/route";
import { POST as aiCritiquePost } from "@/app/api/ai/critique/route";
import {
  DELETE as promptsDelete,
  GET as promptsGet,
  POST as promptsPost,
  PUT as promptsPut,
} from "@/app/api/writing/prompts/route";
import {
  GET as profileGet,
  PUT as profilePut,
} from "@/app/api/writing/profile/route";
import { POST as noteExportPost } from "@/app/api/notes/export/route";
import {
  DELETE as gdriveConfigDelete,
  GET as gdriveConfigGet,
  PUT as gdriveConfigPut,
} from "@/app/api/integrations/gdrive/config/route";
import {
  GET as gdriveSyncGet,
  POST as gdriveSyncPost,
} from "@/app/api/integrations/gdrive/sync/route";

let tempDataDir = "";
let sessionCookie = "";
let csrfToken = "";

function authedReq(
  url: string,
  options: { method?: string; body?: unknown } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("Cookie", `${SESSION_COOKIE_NAME}=${sessionCookie}`);
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (options.method && options.method !== "GET") {
    headers.set("x-csrf-token", csrfToken);
  }
  return new NextRequest(url, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe("Zen Editor Studio Capabilities", () => {
  beforeAll(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cortexmd-zen-test-"));
    process.env.CORTEX_DATA_DIR = tempDataDir;
    process.env.ADMIN_USERNAME = "admin";
    process.env.ADMIN_PASSWORD = "zen-test-password-123";
    process.env.APP_SECRET = "zen-test-secret-0123456789abcdef";

    resetDbHandle();
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);

    const loginReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "admin",
        password: "zen-test-password-123",
      }),
    });
    const loginRes = await loginPost(loginReq);
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    csrfToken = loginJson.csrfToken;
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const match = new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(setCookie);
    expect(match).not.toBeNull();
    sessionCookie = match![1];
  });

  afterAll(() => {
    resetDbHandle();
    if (tempDataDir && fs.existsSync(tempDataDir)) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it("1. Computes word, sentence, and char prose diffs with selective per-hunk accept/reject", () => {
    const orig = "The quick brown fox jumps over the lazy dog. It was very fast.";
    const rev = "The swift red fox leaps over the lazy dog. It was remarkably agile.";

    const wordDiff = computeProseDiff(orig, rev, "word");
    expect(wordDiff.hunks.length).toBeGreaterThanOrEqual(2);

    // Accept all -> matches revised exactly
    const allAccepted = applyProseDiffDecisions(wordDiff, {}, "accept");
    expect(allAccepted).toBe(rev);

    // Reject all -> matches original exactly
    const allRejected = applyProseDiffDecisions(wordDiff, {}, "reject");
    expect(allRejected).toBe(orig);

    // Mixed decision: accept first hunk, reject remaining
    const mixedDecisions: Record<string, "accepted" | "rejected"> = {};
    wordDiff.hunks.forEach((h, idx) => {
      mixedDecisions[h.id] = idx === 0 ? "accepted" : "rejected";
    });
    const mixed = applyProseDiffDecisions(wordDiff, mixedDecisions);
    expect(mixed).not.toBe(orig);
    expect(mixed).not.toBe(rev);
    expect(mixed).toContain("swift");
    expect(mixed).toContain("very fast");

    // Sentence & char granularity both round-trip cleanly
    const sentDiff = computeProseDiff(orig, rev, "sentence");
    expect(applyProseDiffDecisions(sentDiff, {}, "accept")).toBe(rev);
    expect(applyProseDiffDecisions(sentDiff, {}, "reject")).toBe(orig);

    const charDiff = computeProseDiff("teh cat", "the cat", "char");
    expect(charDiff.hunks.length).toBeGreaterThanOrEqual(1);
    expect(applyProseDiffDecisions(charDiff, {}, "accept")).toBe("the cat");
  });

  it("2. Computes live writing metrics and detects terminology glossary violations", () => {
    const md = `---
type: essay
tags: [writing]
---

# Calm Writing

Cortex MD helps writers stay focused. Using Cortex MD keeps notes clean and readable.
`;
    const metrics = computeWritingMetrics(md, [
      { term: "CortexMD", avoid: "Cortex MD, cortex-md" },
    ]);
    expect(metrics.wordCount).toBeGreaterThan(10);
    expect(metrics.readingTimeMin).toBeGreaterThanOrEqual(1);
    expect(metrics.readabilityScore).toBeGreaterThanOrEqual(0);
    expect(metrics.glossaryAlerts).toHaveLength(1);
    expect(metrics.glossaryAlerts[0]).toMatchObject({
      preferred: "CortexMD",
      found: "Cortex MD",
      count: 2,
    });
  });

  it("3. Manages custom AI writing prompts, style profile, and glossary-aware proofreading rewrites", async () => {
    // Seeds built-in prompts automatically
    const listRes = await promptsGet(
      authedReq("http://localhost:3000/api/writing/prompts?workspaceSlug=personal"),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.prompts.length).toBeGreaterThanOrEqual(10);
    expect(listJson.prompts.some((p: { name: string }) => p.name === "Proofread")).toBe(true);

    // Create custom prompt
    const createRes = await promptsPost(
      authedReq("http://localhost:3000/api/writing/prompts", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          name: "Clarify Jargon",
          category: "custom",
          instruction: "Replace corporate jargon with crisp everyday English",
          isPinned: true,
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).prompt;
    expect(created.name).toBe("Clarify Jargon");
    expect(created.isPinned).toBe(true);

    // Update prompt pin status
    const updRes = await promptsPut(
      authedReq("http://localhost:3000/api/writing/prompts", {
        method: "PUT",
        body: {
          workspaceSlug: "personal",
          id: created.id,
          isPinned: false,
        },
      }),
    );
    expect(updRes.status).toBe(200);
    expect((await updRes.json()).prompt.isPinned).toBe(false);

    // Save writing profile with glossary & sentence default diff level
    const profPutRes = await profilePut(
      authedReq("http://localhost:3000/api/writing/profile", {
        method: "PUT",
        body: {
          workspaceSlug: "personal",
          styleGuide: "executive",
          voiceRules: "Always use crisp active voice.",
          defaultDiffLevel: "sentence",
          glossary: [{ term: "CortexMD", avoid: "Cortex MD" }],
        },
      }),
    );
    expect(profPutRes.status).toBe(200);
    const savedProfile = (await profPutRes.json()).profile;
    expect(savedProfile.styleGuide).toBe("executive");
    expect(savedProfile.defaultDiffLevel).toBe("sentence");

    const profGetRes = await profileGet(
      authedReq("http://localhost:3000/api/writing/profile?workspaceSlug=personal"),
    );
    expect(profGetRes.status).toBe(200);
    expect((await profGetRes.json()).profile.glossary).toHaveLength(1);

    // Run AI rewrite -> fixes typos, duplicate words, enforces glossary, preserves frontmatter, returns proseDiff
    const rewriteRes = await aiRewritePost(
      authedReq("http://localhost:3000/api/ai/rewrite", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          scope: "document",
          instruction: "Proofread and fix grammar",
          selectedText: `---\ntype: essay\n---\n\nteh Cortex MD editor doesnt miss the the typos.`,
        },
      }),
    );
    expect(rewriteRes.status).toBe(200);
    const rw = await rewriteRes.json();
    expect(rw.replacementText).toContain("---\ntype: essay\n---");
    expect(rw.replacementText).toContain("The CortexMD editor doesn't miss the typos.");
    expect(rw.diffLevel).toBe("sentence");
    expect(rw.proseDiff.hunks.length).toBeGreaterThanOrEqual(1);

    // Delete custom prompt
    const delRes = await promptsDelete(
      authedReq(
        `http://localhost:3000/api/writing/prompts?workspaceSlug=personal&id=${encodeURIComponent(created.id)}`,
        { method: "DELETE" },
      ),
    );
    expect(delRes.status).toBe(200);
  });

  it("4. Exports valid OOXML .docx, standalone HTML, and clean Markdown, and converts Google Docs HTML to Markdown", async () => {
    const sampleMd = `---
type: memo
tags: [zen]
---

# Quarterly Writing Strategy

> Focus on clarity above all else.

## Key Priorities
- **Precision:** Keep every paragraph tight.
- *Flow:* Maintain smooth transitions.

| Pillar | Status |
| --- | --- |
| Inline Diff | Ready |
`;

    // Direct buffer verification
    const docxBuf = buildDocxBuffer(sampleMd, "Quarterly Writing Strategy");
    // ZIP local file header magic PK\x03\x04
    expect(docxBuf.subarray(0, 4).toString("hex")).toBe("504b0304");
    const rawStr = docxBuf.toString("utf8");
    expect(rawStr).toContain("[Content_Types].xml");
    expect(rawStr).toContain("word/document.xml");
    expect(rawStr).toContain("Quarterly Writing Strategy");
    expect(rawStr).toContain("Inline Diff");

    // API export tests (DOCX, HTML, MD)
    const docxRes = await noteExportPost(
      authedReq("http://localhost:3000/api/notes/export", {
        method: "POST",
        body: { title: "Strategy", markdown: sampleMd, format: "docx" },
      }),
    );
    expect(docxRes.status).toBe(200);
    expect(docxRes.headers.get("content-type")).toContain("wordprocessingml.document");
    const docxBytes = Buffer.from(await docxRes.arrayBuffer());
    expect(docxBytes.subarray(0, 4).toString("hex")).toBe("504b0304");

    const htmlRes = await noteExportPost(
      authedReq("http://localhost:3000/api/notes/export", {
        method: "POST",
        body: {
          title: "Strategy",
          markdown: sampleMd,
          format: "html",
          fontFamily: "serif",
          theme: "paper",
        },
      }),
    );
    expect(htmlRes.status).toBe(200);
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain("<article>");
    expect(htmlBody).toContain("Quarterly Writing Strategy");
    expect(htmlBody).not.toContain("type: memo");

    // Clean standalone HTML helper + Google Docs HTML -> Markdown conversion
    const docsHtml = buildCleanHtmlDocument(sampleMd, "Strategy", { forGoogleDocs: true });
    const roundTripped = htmlToMarkdown(docsHtml);
    expect(roundTripped).toContain("# Quarterly Writing Strategy");
    expect(roundTripped).toContain("**Precision:**");
  });

  it("5. Exposes Zen writing templates and persists encrypted Google Drive config & note sync links", async () => {
    const wsRes = await workspacesGet(
      authedReq("http://localhost:3000/api/workspaces?slug=personal"),
    );
    expect(wsRes.status).toBe(200);
    const wsJson = await wsRes.json();
    const tplIds = (wsJson.templates as Array<{ id: string }>).map((t) => t.id);
    expect(tplIds).toEqual(expect.arrayContaining(["essay", "memo", "prd", "blog", "email"]));

    // Create note from new Essay template
    const createNoteRes = await notesPost(
      authedReq("http://localhost:3000/api/notes", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          title: "On Calm Software",
          templateId: "essay",
        },
      }),
    );
    expect(createNoteRes.status).toBe(201);
    const createdNote = (await createNoteRes.json()).note;
    expect(createdNote.body).toContain("## Thesis");

    // Save Google Drive credentials (encrypted, never leaked back)
    const cfgPut = await gdriveConfigPut(
      authedReq("http://localhost:3000/api/integrations/gdrive/config", {
        method: "PUT",
        body: {
          clientId: "test-client-id.apps.googleusercontent.com",
          clientSecret: "super-secret-value-never-exposed",
          accessToken: "ya29.test-access-token",
          folderId: "folder-123",
        },
      }),
    );
    expect(cfgPut.status).toBe(200);
    const cfgJson = await cfgPut.json();
    expect(cfgJson.status.connected).toBe(true);
    expect(cfgJson.status.hasClientCredentials).toBe(true);
    expect(JSON.stringify(cfgJson)).not.toContain("super-secret-value-never-exposed");
    expect(JSON.stringify(cfgJson)).not.toContain("ya29.test-access-token");

    // Link & unlink note with Google Doc metadata
    const linkRes = await gdriveSyncPost(
      authedReq("http://localhost:3000/api/integrations/gdrive/sync", {
        method: "POST",
        body: {
          action: "link",
          workspaceSlug: "personal",
          noteId: createdNote.id,
          gdriveFileId: "gdoc-abc-123",
          gdriveName: "On Calm Software",
        },
      }),
    );
    expect(linkRes.status).toBe(200);
    expect((await linkRes.json()).link.gdriveFileId).toBe("gdoc-abc-123");

    const linksList = await gdriveSyncGet(
      authedReq("http://localhost:3000/api/integrations/gdrive/sync?workspaceSlug=personal"),
    );
    expect(linksList.status).toBe(200);
    expect((await linksList.json()).links).toHaveLength(1);

    const unlinkRes = await gdriveSyncPost(
      authedReq("http://localhost:3000/api/integrations/gdrive/sync", {
        method: "POST",
        body: {
          action: "unlink",
          workspaceSlug: "personal",
          noteId: createdNote.id,
        },
      }),
    );
    expect(unlinkRes.status).toBe(200);

    // Disconnect Google Drive
    const discRes = await gdriveConfigDelete(
      authedReq("http://localhost:3000/api/integrations/gdrive/config", {
        method: "DELETE",
      }),
    );
    expect(discRes.status).toBe(200);
    expect((await discRes.json()).status.connected).toBe(false);

    const cfgGet = await gdriveConfigGet(
      authedReq("http://localhost:3000/api/integrations/gdrive/config"),
    );
    expect((await cfgGet.json()).status.connected).toBe(false);
  });

  it("6. Preserves inline code/WikiLinks/URLs during proofreading and computes Find & Focus backdrop accurately", async () => {
    // Inline code, WikiLinks, and URLs must never be mangled by proofreader capitalization/punctuation rules
    const rwRes = await aiRewritePost(
      authedReq("http://localhost:3000/api/ai/rewrite", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          scope: "selection",
          instruction: "Proofread and fix grammar",
          selectedText:
            "save teh `.md` file inside [[notes.draft]] and check https://zeneditor.co/docs.html today",
        },
      }),
    );
    expect(rwRes.status).toBe(200);
    const rw = await rwRes.json();
    expect(rw.replacementText).toContain("the `.md` file");
    expect(rw.replacementText).not.toContain("`.Md`");
    expect(rw.replacementText).toContain("[[notes.draft]]");
    expect(rw.replacementText).toContain("https://zeneditor.co/docs.html");

    // In-note Find & Replace matching (case-insensitive, case-sensitive, regex, invalid regex)
    const sample = "# Calm Writing\n\nWrite with **calm** focus.\n\nCalm minds write clearly.";
    expect(findMatchesInText(sample, "calm")).toHaveLength(3);
    expect(findMatchesInText(sample, "Calm", { caseSensitive: true })).toHaveLength(2);
    expect(findMatchesInText(sample, "\\bwrite\\b", { regex: true })).toHaveLength(2);
    expect(findMatchesInText(sample, "[invalid(", { regex: true })).toEqual([]);

    // Synchronized backdrop: Paragraph Focus dimming + Live Markdown markers + Find marks
    const matches = findMatchesInText(sample, "calm");
    const htmlFocus = buildEditorBackdropHtml({
      text: sample,
      cursorOffset: 20, // inside paragraph 2 ("Write with **calm** focus.")
      cursorLineIndex: 2,
      focusParagraph: true,
      liveSyntax: true,
      findMatches: [],
      activeMatchIndex: 0,
    });
    expect(htmlFocus).toContain("zen-backdrop-para-dim");
    expect(htmlFocus).toContain("zen-backdrop-para-active");
    expect(htmlFocus).toContain("zen-md-heading");
    expect(htmlFocus).toContain("zen-md-bold");

    const htmlFind = buildEditorBackdropHtml({
      text: sample,
      cursorOffset: 0,
      cursorLineIndex: 0,
      focusParagraph: false,
      liveSyntax: false,
      findMatches: matches,
      activeMatchIndex: 1,
    });
    expect(htmlFind).toContain("zen-find-mark-active");
    expect(htmlFind).toContain("zen-find-mark");
  });

  it("7. Generates actionable AI Editorial Critique margin comments and streams SSE inline rewrites", async () => {
    const draft = [
      "---",
      "type: essay",
      "---",
      "",
      "# Editorial Draft",
      "",
      "In order to ship faster, teams basically need to avoid the the redundant phrasing.",
      "The release was approved by leadership after a very careful review.",
      "Visit [Zen Docs](https://zeneditor.co) for details.",
      "---",
    ].join("\n");

    // 1. AI Critique Margin Comments endpoint
    const critRes = await aiCritiquePost(
      authedReq("http://localhost:3000/api/ai/critique", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          markdown: draft,
          providerId: "local-hybrid",
        },
      }),
    );
    expect(critRes.status).toBe(200);
    const critJson = await critRes.json();
    expect(critJson.comments.length).toBeGreaterThanOrEqual(3);
    expect(
      critJson.comments.some((c: { quote: string; suggestion: string }) =>
        c.quote.toLowerCase() === "in order to" && c.suggestion.toLowerCase() === "to",
      ),
    ).toBe(true);
    expect(
      critJson.comments.some((c: { category: string; quote: string }) =>
        c.category === "grammar" && c.quote.toLowerCase() === "the the",
      ),
    ).toBe(true);

    // 2. SSE Streaming Inline Rewrite
    const streamRes = await aiRewritePost(
      authedReq("http://localhost:3000/api/ai/rewrite", {
        method: "POST",
        body: {
          workspaceSlug: "personal",
          scope: "selection",
          instruction: "Proofread and tighten wording",
          selectedText: "In order to write clearly, fix teh draft.",
          providerId: "local-hybrid",
          stream: true,
        },
      }),
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await streamRes.text();
    expect(sseText).toContain("event: status");
    expect(sseText).toContain("event: chunk");
    expect(sseText).toContain("event: done");
    const doneMatch = /event: done\ndata: (.+)\n\n/.exec(sseText);
    expect(doneMatch).not.toBeNull();
    const donePayload = JSON.parse(doneMatch![1]);
    expect(donePayload.replacementText).toContain("the draft");
    expect(donePayload.proseDiff.hunks.length).toBeGreaterThanOrEqual(1);

    // 3. Live Markdown styling includes links and horizontal rules
    const styledHtml = buildEditorBackdropHtml({
      text: draft,
      cursorOffset: 0,
      cursorLineIndex: 0,
      focusParagraph: false,
      liveSyntax: true,
      findMatches: [],
      activeMatchIndex: 0,
    });
    expect(styledHtml).toContain("underline underline-offset-2");
    expect(styledHtml).toContain("zen-md-marker");
  });
});
