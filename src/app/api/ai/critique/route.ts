import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isPathPermittedForAi } from "@/lib/ai/acl";
import { invokeExternalProvider, ProviderId } from "@/lib/ai/providers";
import { checkRateLimit, getClientKey, requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { CritiqueCommentItem, WritingProfileItem } from "@/lib/types";
import {
  buildWritingProfilePromptContext,
  getWritingProfile,
} from "@/lib/writing";

const WORDY_PATTERNS: Array<{ re: RegExp; replacement: string; reason: string }> = [
  { re: /\bin order to\b/gi, replacement: "to", reason: "Trim redundant filler phrase for sharper prose." },
  { re: /\bdue to the fact that\b/gi, replacement: "because", reason: "Replace wordy connector with a direct conjunction." },
  { re: /\bat this point in time\b/gi, replacement: "now", reason: "Tighten verbose time expression." },
  { re: /\ba large number of\b/gi, replacement: "many", reason: "Use a single concrete quantifier." },
  { re: /\bfor the purpose of\b/gi, replacement: "for", reason: "Simplify prepositional clutter." },
  { re: /\bin the event that\b/gi, replacement: "if", reason: "Prefer concise conditional phrasing." },
  { re: /\butilize\b/gi, replacement: "use", reason: "Prefer plain, direct vocabulary over corporate jargon." },
];

const HEDGING_RE = /\b(basically|actually|very|really|quite|just|simply)\s+([a-z]{3,})\b/gi;
const DUP_WORD_RE = /\b([A-Za-z]{2,})\s+\1\b/gi;
const PASSIVE_RE = /\b(was|were|is|are|been)\s+([a-z]+ed)\s+by\b/gi;

function stripFrontmatterAndCode(md: string): string {
  const withoutFm = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return withoutFm.replace(/```[\s\S]*?```/g, "");
}

function buildLocalCritiqueComments(
  markdown: string,
  profile: WritingProfileItem,
): CritiqueCommentItem[] {
  const body = stripFrontmatterAndCode(markdown);
  const comments: CritiqueCommentItem[] = [];
  const seenQuotes = new Set<string>();

  const pushUnique = (item: Omit<CritiqueCommentItem, "id">) => {
    const key = item.quote.trim().toLowerCase();
    if (!key || seenQuotes.has(key) || comments.length >= 12) return;
    seenQuotes.add(key);
    comments.push({
      id: `crit-${comments.length + 1}`,
      ...item,
    });
  };

  // 1. Glossary terminology violations
  for (const entry of profile.glossary || []) {
    if (!entry.term?.trim() || !entry.avoid?.trim()) continue;
    const avoided = entry.avoid
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const bad of avoided) {
      const re = new RegExp(`\\b${bad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const m = re.exec(body);
      if (m) {
        pushUnique({
          quote: m[0],
          category: "tone",
          comment: `Glossary rule: prefer "${entry.term.trim()}" instead of "${m[0]}".`,
          suggestion: entry.term.trim(),
        });
      }
    }
  }

  // 2. Repeated adjacent words ("the the")
  let m: RegExpExecArray | null;
  DUP_WORD_RE.lastIndex = 0;
  while ((m = DUP_WORD_RE.exec(body)) !== null) {
    pushUnique({
      quote: m[0],
      category: "grammar",
      comment: `Repeated word "${m[1]}". Remove the duplicate.`,
      suggestion: m[1],
    });
  }

  // 3. Wordy phrases
  for (const rule of WORDY_PATTERNS) {
    rule.re.lastIndex = 0;
    const found = rule.re.exec(body);
    if (found) {
      const replacement =
        found[0][0] === found[0][0].toUpperCase()
          ? rule.replacement[0].toUpperCase() + rule.replacement.slice(1)
          : rule.replacement;
      pushUnique({
        quote: found[0],
        category: "conciseness",
        comment: rule.reason,
        suggestion: replacement,
      });
    }
  }

  // 4. Hedging / filler qualifiers
  HEDGING_RE.lastIndex = 0;
  while ((m = HEDGING_RE.exec(body)) !== null) {
    pushUnique({
      quote: m[0],
      category: "conciseness",
      comment: `Filler qualifier "${m[1]}" softens impact. Drop it for stronger voice.`,
      suggestion: m[2],
    });
  }

  // 5. Passive voice constructions
  PASSIVE_RE.lastIndex = 0;
  while ((m = PASSIVE_RE.exec(body)) !== null) {
    pushUnique({
      quote: m[0],
      category: "clarity",
      comment: "Passive voice detected. Consider rewriting with an active subject.",
      suggestion: "",
    });
  }

  // 6. Long sentences (> 32 words)
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith(">"));
  for (const line of lines) {
    const sentences = line.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const words = sentence.split(/\s+/).filter(Boolean);
      if (words.length >= 32) {
        const mid = Math.floor(words.length / 2);
        const commaIdx = sentence.indexOf(", ", Math.floor(sentence.length * 0.35));
        const suggestion =
          commaIdx > 0
            ? `${sentence.slice(0, commaIdx)}. ${sentence[commaIdx + 2].toUpperCase()}${sentence.slice(commaIdx + 3)}`
            : `${words.slice(0, mid).join(" ")}. ${words[mid][0].toUpperCase()}${words[mid].slice(1)} ${words.slice(mid + 1).join(" ")}`;
        pushUnique({
          quote: sentence,
          category: "structure",
          comment: `Long sentence (${words.length} words). Split into two crisp sentences for easier scanning.`,
          suggestion,
        });
      }
    }
  }

  // 7. If clean prose has no obvious issues, give one structural reflection note
  if (comments.length === 0 && body.trim().length > 40) {
    const firstSentence =
      lines
        .join(" ")
        .split(/(?<=[.!?])\s+/)
        .find((s) => s.length > 20) || body.trim().slice(0, 100);
    pushUnique({
      quote: firstSentence,
      category: "clarity",
      comment:
        "Clean draft — no mechanical grammar or wordiness issues found. Consider tightening your opening claim for even sharper impact.",
      suggestion: "",
    });
  }

  return comments;
}

function parseExternalCritiqueJson(raw: string): CritiqueCommentItem[] {
  const match = /\[[\s\S]*\]/.exec(raw);
  if (!match) return [];
  try {
    const arr = JSON.parse(match[0]) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr)) return [];
    const allowedCats = new Set(["clarity", "conciseness", "tone", "structure", "grammar"]);
    return arr
      .slice(0, 12)
      .map((item, idx) => {
        const rawCat = String(item.category || "clarity").toLowerCase();
        const category = (
          allowedCats.has(rawCat) ? rawCat : "clarity"
        ) as CritiqueCommentItem["category"];
        return {
          id: `crit-ai-${idx + 1}`,
          quote: String(item.quote || "").trim(),
          category,
          comment: String(item.comment || "").trim(),
          suggestion: String(item.suggestion || "").trim(),
        };
      })
      .filter((c) => c.quote && c.comment);
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rate = checkRateLimit(getClientKey(req, "ai-critique"), 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "AI critique rate limit exceeded." },
      { status: 429 },
    );
  }

  let body: {
    workspaceSlug?: string;
    noteRelPath?: string;
    markdown?: string;
    providerId?: ProviderId;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const markdown = typeof body.markdown === "string" ? body.markdown : "";
  if (!markdown.trim()) {
    return NextResponse.json({ error: "markdown content is required" }, { status: 400 });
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
  const providerId: ProviderId = body.providerId || "local-hybrid";

  let comments: CritiqueCommentItem[] = [];
  let modelUsed = "cortex-editorial-local";
  let fallbackWarning: string | undefined;

  if (providerId === "local-hybrid") {
    comments = buildLocalCritiqueComments(markdown, writingProfile);
  } else {
    try {
      const resp = await invokeExternalProvider(providerId, {
        systemPrompt: [
          "You are a sharp, minimalist senior editor reviewing a Markdown draft.",
          "Return ONLY a JSON array (max 8 items) of actionable margin comments.",
          'Each item MUST be {"quote":"exact substring from draft","category":"clarity|conciseness|tone|structure|grammar","comment":"brief sharp editorial note","suggestion":"direct drop-in replacement for quote or empty string"}.',
          "Never rewrite the whole document; keep quotes exact so the editor can highlight and diff them inline.",
        ].join(" "),
        userPrompt: `Critique this Markdown draft:\n\n${markdown.slice(0, 16000)}`,
        contextBlock: profileContext,
      });
      const parsed = parseExternalCritiqueJson(resp.text);
      if (parsed.length > 0) {
        comments = parsed;
        modelUsed = resp.modelUsed;
      } else {
        fallbackWarning = `${providerId} returned unstructured critique. Used local editorial analyzer.`;
        comments = buildLocalCritiqueComments(markdown, writingProfile);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Provider unavailable";
      fallbackWarning = `${providerId} unavailable (${reason}). Used local editorial analyzer.`;
      comments = buildLocalCritiqueComments(markdown, writingProfile);
    }
  }

  db.prepare(
    `INSERT INTO ai_audit_logs (id, workspace_id, conversation_id, provider_id, tool_name, target_path, action_status, details_json, created_at)
     VALUES (?, ?, NULL, ?, 'editorial_critique', ?, 'completed', ?, ?)`,
  ).run(
    crypto.randomUUID(),
    ws.id,
    providerId,
    relPath || "(draft)",
    JSON.stringify({
      commentsCount: comments.length,
      modelUsed,
      fallbackUsed: Boolean(fallbackWarning),
    }),
    Date.now(),
  );

  return NextResponse.json({
    comments,
    providerUsed: providerId,
    modelUsed,
    fallbackWarning,
  });
}
