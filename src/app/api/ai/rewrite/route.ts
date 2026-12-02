import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isPathPermittedForAi } from "@/lib/ai/acl";
import { createUnifiedDiff } from "@/lib/ai/agent";
import { invokeExternalProvider, ProviderId } from "@/lib/ai/providers";
import { checkRateLimit, getClientKey, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { computeProseDiff } from "@/lib/prose-diff";
import { DiffGranularity, WritingGlossaryEntry, WritingProfileItem } from "@/lib/types";
import {
  buildWritingProfilePromptContext,
  getWritingProfile,
} from "@/lib/writing";

function splitNonEmptyLines(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function stripBulletPrefix(line: string): string {
  return line
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+\.\s+/, "")
    .trim();
}

const COMMON_TYPOS: Array<[RegExp, string]> = [
  [/\bteh\b/g, "the"],
  [/\bTeh\b/g, "The"],
  [/\brecieve\b/g, "receive"],
  [/\bRecieve\b/g, "Receive"],
  [/\bseperate\b/g, "separate"],
  [/\bdefinately\b/g, "definitely"],
  [/\boccured\b/g, "occurred"],
  [/\buntill\b/g, "until"],
  [/\bwich\b/g, "which"],
  [/\bthier\b/g, "their"],
  [/\bdoesnt\b/g, "doesn't"],
  [/\bdont\b/g, "don't"],
  [/\bcant\b/g, "can't"],
  [/\bwont\b/g, "won't"],
  [/\bisnt\b/g, "isn't"],
  [/\bwasnt\b/g, "wasn't"],
  [/\barent\b/g, "aren't"],
  [/\bive\b/g, "I've"],
  [/\bim\b/g, "I'm"],
];

function applyGlossary(text: string, glossary: WritingGlossaryEntry[]): string {
  let out = text;
  for (const entry of glossary) {
    if (!entry.term?.trim() || !entry.avoid?.trim()) continue;
    const avoided = entry.avoid
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const bad of avoided) {
      const escaped = bad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(`\\b${escaped}\\b`, "gi"), entry.term.trim());
    }
  }
  return out;
}

function proofreadLine(line: string): string {
  // Preserve code fences, frontmatter delimiters, tables, and headings markers
  if (/^(---|```|\|)/.test(line.trim())) return line;
  const prefixMatch = /^(\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+|>\s+)?)(.*)$/.exec(line);
  const prefix = prefixMatch ? prefixMatch[1] : "";
  let body = prefixMatch ? prefixMatch[2] : line;

  // Mask inline code spans, [[WikiLinks]], Markdown links, and URLs so proofreading never corrupts them
  const masks: string[] = [];
  body = body.replace(
    /`[^`]+`|!\[\[[^\]]+\]\]|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\)|https?:\/\/\S+/g,
    (match) => {
      const idx = masks.length;
      masks.push(match);
      return `__CORTEXMASK${idx}__`;
    },
  );

  // Fix repeated adjacent words ("the the" -> "the")
  body = body.replace(/\b([A-Za-z]+)\s+\1\b/gi, "$1");
  // Fix common typos
  for (const [re, replacement] of COMMON_TYPOS) {
    body = body.replace(re, replacement);
  }
  // Fix spacing around punctuation
  body = body
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;!?])([A-Za-z])/g, "$1 $2")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/g, "");

  // Capitalize start of plain sentences
  if (body && /^[a-z]/.test(body) && !prefix.includes("`")) {
    body = body.charAt(0).toUpperCase() + body.slice(1);
  }
  body = body.replace(/([.!?]\s+)([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());

  // Restore masked inline code, WikiLinks, and URLs verbatim
  body = body.replace(/__CORTEXMASK(\d+)__/g, (_, i: string) => masks[Number(i)] ?? "");

  return prefix + body;
}

function deterministicRewrite(
  selectedText: string,
  instruction: string,
  profile?: WritingProfileItem,
): string {
  const lower = instruction.toLowerCase();
  const normalizedInput = selectedText.replace(/\r\n/g, "\n");
  const trimmed = normalizedInput.trim();
  const glossary = profile?.glossary || [];

  // Preserve leading YAML frontmatter and outer leading/trailing newlines untouched
  const fmMatch = /^---\n[\s\S]*?\n---\n+/.exec(normalizedInput);
  const fmPrefix = fmMatch ? fmMatch[0] : "";
  const afterFm = fmMatch ? normalizedInput.slice(fmPrefix.length) : normalizedInput;
  const leadingWs = /^\n+/.exec(afterFm)?.[0] || "";
  const trailingWs = /\n+$/.exec(afterFm)?.[0] || "";
  const workingText = afterFm.trim();

  const finalize = (result: string) => {
    const withGlossary = glossary.length > 0 ? applyGlossary(result, glossary) : result;
    return `${fmPrefix}${leadingWs}${withGlossary}${trailingWs}`;
  };

  if (/\b(task|checklist|todo)\b/.test(lower)) {
    const items = splitNonEmptyLines(workingText).map(stripBulletPrefix);
    if (items.length <= 1 && /[.!?]\s+/.test(workingText)) {
      return finalize(
        workingText
          .split(/(?<=[.!?])\s+/)
          .map((s) => `- [ ] ${s.trim()}`)
          .join("\n"),
      );
    }
    return finalize(items.map((item) => `- [ ] ${item}`).join("\n"));
  }

  if (/\b(bullet|bullets|list)\b/.test(lower)) {
    const lines = splitNonEmptyLines(workingText);
    if (lines.length === 1 && /[,;]\s+/.test(lines[0]) && lines[0].length > 55) {
      return finalize(
        lines[0]
          .split(/[,;]\s+/)
          .map((part) => `- ${stripBulletPrefix(part)}`)
          .join("\n"),
      );
    }
    if (lines.length === 1 && /[.!?]\s+/.test(lines[0])) {
      return finalize(
        lines[0]
          .split(/(?<=[.!?])\s+/)
          .map((part) => `- ${stripBulletPrefix(part)}`)
          .join("\n"),
      );
    }
    return finalize(lines.map((line) => `- ${stripBulletPrefix(line)}`).join("\n"));
  }

  if (/\b(table|tabular)\b/.test(lower)) {
    const lines = splitNonEmptyLines(workingText).map(stripBulletPrefix);
    const rows = lines.map((line) => {
      const colonIdx = line.indexOf(":");
      if (colonIdx > 0 && colonIdx < 48) {
        return [line.slice(0, colonIdx).trim(), line.slice(colonIdx + 1).trim()];
      }
      const dashParts = line.split(/\s+[—–-]{1,2}\s+/);
      if (dashParts.length >= 2) {
        return [dashParts[0].trim(), dashParts.slice(1).join(" - ").trim()];
      }
      const pipeParts = line.split("|").map((p) => p.trim()).filter(Boolean);
      if (pipeParts.length >= 2) {
        return [pipeParts[0], pipeParts.slice(1).join(" / ")];
      }
      return [line, "—"];
    });
    const tableLines = [
      "| Item | Details |",
      "| --- | --- |",
      ...rows.map(([k, v]) => `| ${k.replace(/\|/g, "\\|")} | ${v.replace(/\|/g, "\\|")} |`),
    ];
    return finalize(tableLines.join("\n"));
  }

  if (/\b(callout|quote|highlight)\b/.test(lower)) {
    const quoted = workingText
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    return finalize(`> [!NOTE] Key Takeaway\n${quoted}`);
  }

  if (/\b(concise|tighten|short|summarize|summary|tldr|executive)\b/.test(lower)) {
    let compact = workingText
      .replace(/\b(in order to)\b/gi, "to")
      .replace(/\b(due to the fact that|because of the fact that)\b/gi, "because")
      .replace(/\b(at this point in time)\b/gi, "now")
      .replace(/\b(a large number of)\b/gi, "many")
      .replace(/\b(in the event that)\b/gi, "if")
      .replace(/\b(for the purpose of)\b/gi, "for")
      .replace(/\b(utilize)\b/gi, "use")
      .replace(/\b(basically|actually|really|very|quite|just|simply)\s+/gi, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    compact = compact
      .split("\n")
      .map((line) => proofreadLine(line))
      .join("\n");

    if (/\b(summarize|summary|tldr)\b/.test(lower) && compact.length > 220) {
      const sentences = compact.split(/(?<=[.!?])\s+/);
      if (sentences.length > 3) {
        compact = sentences.slice(0, Math.max(2, Math.ceil(sentences.length / 2))).join(" ");
      }
    }
    return finalize(compact);
  }

  if (/\b(expand|elaborate|detail)\b/.test(lower)) {
    const baseLines = splitNonEmptyLines(workingText);
    const titleHint = stripBulletPrefix(baseLines[0] || "Key Concept").replace(/[.!?]+$/, "");
    return finalize(
      [
        workingText,
        "",
        `- **Why it matters:** Clarifies scope and dependencies around ${titleHint.slice(0, 64)}.`,
        "- **Verification:** Confirm linked notes, assumptions, and owner next steps.",
      ].join("\n"),
    );
  }

  if (/\b(proofread|polish|grammar|fix|clean|format|flow|style|tone|academic|friendly|conversational)\b/.test(lower)) {
    let inCode = false;
    const processed = workingText
      .split("\n")
      .map((line) => {
        if (/^```/.test(line.trim())) {
          inCode = !inCode;
          return line;
        }
        if (inCode) return line;
        let next = proofreadLine(line);
        if (/\b(academic|formal|apa)\b/.test(lower)) {
          next = next
            .replace(/\bdon't\b/gi, "do not")
            .replace(/\bcan't\b/gi, "cannot")
            .replace(/\bwon't\b/gi, "will not")
            .replace(/\bisn't\b/gi, "is not")
            .replace(/\bdoesn't\b/gi, "does not");
        }
        return next;
      })
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
    return finalize(processed);
  }

  if (/\b(translate|spanish|french|german|japanese|chinese)\b/.test(lower)) {
    const langMatch = /\b(spanish|french|german|japanese|chinese|portuguese|italian|korean)\b/i.exec(
      instruction,
    );
    const lang = langMatch ? langMatch[1] : "target language";
    const cleaned = workingText
      .split("\n")
      .map((l) => proofreadLine(l))
      .join("\n");
    return finalize(
      `${cleaned}\n\n> [!TIP] Connect an external LLM provider (Ollama, Gemini, or Copilot) in Settings for full neural translation into ${lang}.`,
    );
  }

  // Fallback smart structure-preserving rewrite guided by custom instruction + proofread + glossary
  const normalized = workingText
    .split("\n")
    .map((line) => proofreadLine(line))
    .join("\n");
  if (normalized !== workingText) {
    return finalize(normalized);
  }
  return finalize(
    `${normalized}\n\n<!-- AI Inline Edit (${instruction.slice(0, 60).replace(/-->/g, "")}) -->`,
  );
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rate = checkRateLimit(getClientKey(req, "ai-rewrite"), 50, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Inline AI rewrite rate limit exceeded." },
      { status: 429 },
    );
  }

  let body: {
    workspaceSlug?: string;
    noteRelPath?: string;
    selectedText?: string;
    instruction?: string;
    providerId?: ProviderId;
    diffLevel?: DiffGranularity;
    scope?: "selection" | "document";
    targetLanguage?: string;
    stream?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const selectedText = typeof body.selectedText === "string" ? body.selectedText : "";
  const instruction = (body.instruction || "").trim() || "Polish clarity and grammar";
  if (!selectedText.trim()) {
    return NextResponse.json({ error: "selectedText is required" }, { status: 400 });
  }

  const db = getDb();
  const ws = body.workspaceSlug
    ? (db
        .prepare("SELECT id, slug FROM workspaces WHERE slug = ?")
        .get(body.workspaceSlug) as unknown as { id: string; slug: string } | undefined)
    : (db
        .prepare("SELECT id, slug FROM workspaces ORDER BY created_at ASC LIMIT 1")
        .get() as unknown as { id: string; slug: string } | undefined);

  if (!ws) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  const relPath = (body.noteRelPath || "").trim();
  if (relPath && !isPathPermittedForAi(ws.id, relPath)) {
    return NextResponse.json(
      { error: "Folder AI policy denies AI access to this note path" },
      { status: 403 },
    );
  }

  const writingProfile = getWritingProfile(ws.id);
  const profileContext = buildWritingProfilePromptContext(writingProfile);
  const diffLevel: DiffGranularity =
    body.diffLevel === "word" || body.diffLevel === "sentence" || body.diffLevel === "char"
      ? body.diffLevel
      : writingProfile.defaultDiffLevel;

  const providerId: ProviderId = body.providerId || "local-hybrid";
  const effectiveInstruction = body.targetLanguage
    ? `${instruction} (Target language: ${body.targetLanguage})`
    : instruction;

  async function executeRewrite() {
    let replacementText = "";
    let modelUsed = "cortex-zen-local";
    let fallbackWarning: string | undefined;

    if (providerId === "local-hybrid") {
      replacementText = deterministicRewrite(selectedText, effectiveInstruction, writingProfile);
    } else {
      try {
        const resp = await invokeExternalProvider(providerId, {
          systemPrompt: [
            "You are Zen Editor AI inside CortexMD, an editorial-grade Markdown writing assistant.",
            "Rewrite ONLY the provided text according to the user's instruction.",
            "Preserve Markdown structure (headings, tables, lists, code blocks, YAML frontmatter, and [[WikiLinks]]) unless the instruction explicitly asks to change structure.",
            "Make precise, surgical improvements where possible so inline diffs stay clean and reviewable.",
            "Output ONLY the replacement Markdown text without surrounding code fences or commentary.",
          ].join(" "),
          userPrompt: `Instruction: ${effectiveInstruction}\n\n${
            body.scope === "document" ? "Document Markdown" : "Selected Markdown"
          }:\n${selectedText}`,
          contextBlock: [
            relPath ? `Target file: ${relPath}` : "",
            profileContext,
          ]
            .filter(Boolean)
            .join("\n\n"),
        });
        replacementText =
          resp.text.trim() ||
          deterministicRewrite(selectedText, effectiveInstruction, writingProfile);
        modelUsed = resp.modelUsed;
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Provider unavailable";
        fallbackWarning = `${providerId} unavailable (${reason}). Used deterministic local editor pass.`;
        replacementText = deterministicRewrite(selectedText, effectiveInstruction, writingProfile);
      }
    }

    const diffPreview = createUnifiedDiff(
      relPath || "selection.md",
      selectedText,
      replacementText,
    );
    const proseDiff = computeProseDiff(selectedText, replacementText, diffLevel);

    db.prepare(
      `INSERT INTO ai_audit_logs (id, workspace_id, conversation_id, provider_id, tool_name, target_path, action_status, details_json, created_at)
       VALUES (?, ?, NULL, ?, 'inline_rewrite', ?, 'completed', ?, ?)`,
    ).run(
      crypto.randomUUID(),
      ws!.id,
      providerId,
      relPath || "(selection)",
      JSON.stringify({
        instruction: effectiveInstruction,
        scope: body.scope || "selection",
        diffLevel,
        modelUsed,
        hunksCount: proseDiff.hunks.length,
        originalChars: selectedText.length,
        replacementChars: replacementText.length,
        fallbackUsed: Boolean(fallbackWarning),
      }),
      Date.now(),
    );

    return {
      originalText: selectedText,
      replacementText,
      diffPreview,
      proseDiff,
      diffLevel,
      providerUsed: providerId,
      modelUsed,
      fallbackWarning,
    };
  }

  if (body.stream) {
    const encoder = new TextEncoder();
    const sseStream = new ReadableStream({
      async start(controller) {
        const sendEvent = (event: string, payload: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`),
          );
        };
        try {
          sendEvent("status", {
            message: `Running ${providerId} editorial pass…`,
            providerId,
          });
          const result = await executeRewrite();
          // Emit progressive prose chunks so the UI renders live streaming output
          const chunkSize = Math.max(48, Math.ceil(result.replacementText.length / 8));
          let partial = "";
          for (let i = 0; i < result.replacementText.length; i += chunkSize) {
            const delta = result.replacementText.slice(i, i + chunkSize);
            partial += delta;
            sendEvent("chunk", { delta, partial });
          }
          sendEvent("done", result);
        } catch (err) {
          sendEvent("error", {
            error: err instanceof Error ? err.message : "Streaming rewrite failed",
          });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(sseStream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const payload = await executeRewrite();
  return NextResponse.json(payload);
}
