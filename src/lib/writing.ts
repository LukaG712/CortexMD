import crypto from "node:crypto";
import { getDb } from "./db";
import {
  DiffGranularity,
  WritingGlossaryEntry,
  WritingProfileItem,
  WritingPromptItem,
} from "./types";

export const STYLE_GUIDE_DESCRIPTIONS: Record<
  WritingProfileItem["styleGuide"],
  { label: string; rules: string }
> = {
  none: {
    label: "No Preset Style Guide",
    rules: "",
  },
  executive: {
    label: "Concise Executive",
    rules:
      "Lead with the key takeaway. Use crisp active voice, short paragraphs, and eliminate filler words or hedging.",
  },
  editorial: {
    label: "Editorial / Essay",
    rules:
      "Prioritize vivid cadence, smooth transitions, varied sentence rhythm, and clear argumentative flow.",
  },
  technical: {
    label: "Technical Docs",
    rules:
      "Use precise terminology, imperative instructions, scannable lists/tables, and preserve code/Markdown syntax strictly.",
  },
  apa: {
    label: "APA Academic",
    rules:
      "Maintain formal objective scholarly tone, avoid contractions and colloquialisms, and ensure clear topic sentences.",
  },
  chicago: {
    label: "Chicago Manual",
    rules:
      "Use serial commas, clean punctuation, consistent capitalization, and refined literary clarity.",
  },
  conversational: {
    label: "Warm & Conversational",
    rules:
      "Write like a thoughtful human speaking directly to a smart friend — approachable, clear, and jargon-free.",
  },
};

interface BuiltinPromptSeed {
  name: string;
  category: WritingPromptItem["category"];
  instruction: string;
  targetLanguage?: string;
  isPinned: boolean;
  sortOrder: number;
}

const BUILTIN_WRITING_PROMPTS: BuiltinPromptSeed[] = [
  {
    name: "Proofread",
    category: "edit",
    instruction:
      "Proofread carefully: fix grammar, spelling, punctuation, and awkward phrasing while preserving exact meaning, voice, and Markdown formatting.",
    isPinned: true,
    sortOrder: 10,
  },
  {
    name: "Tighten",
    category: "edit",
    instruction:
      "Make this tighter and more concise. Cut filler, redundancy, and weak qualifiers without losing key facts or structure.",
    isPinned: true,
    sortOrder: 20,
  },
  {
    name: "Polish Flow",
    category: "edit",
    instruction:
      "Improve readability, rhythm, and sentence transitions while preserving all Markdown headings, lists, and [[WikiLinks]].",
    isPinned: true,
    sortOrder: 30,
  },
  {
    name: "Executive Tone",
    category: "tone",
    instruction:
      "Rewrite in a crisp, confident, executive tone suitable for leadership memos.",
    isPinned: true,
    sortOrder: 40,
  },
  {
    name: "Friendly Tone",
    category: "tone",
    instruction:
      "Rewrite in a warm, natural, conversational tone while keeping it clear and respectful.",
    isPinned: false,
    sortOrder: 50,
  },
  {
    name: "Summarize",
    category: "structure",
    instruction:
      "Summarize the core points clearly and concisely as a brief takeaway.",
    isPinned: false,
    sortOrder: 60,
  },
  {
    name: "Expand",
    category: "structure",
    instruction:
      "Expand with concrete supporting detail, clearer reasoning, and logical next steps.",
    isPinned: false,
    sortOrder: 70,
  },
  {
    name: "Bullets",
    category: "structure",
    instruction: "Convert into clean, scannable Markdown bullet points.",
    isPinned: false,
    sortOrder: 80,
  },
  {
    name: "Checklist",
    category: "structure",
    instruction: "Convert into actionable Markdown task checkboxes (- [ ]).",
    isPinned: false,
    sortOrder: 90,
  },
  {
    name: "Table",
    category: "structure",
    instruction: "Structure the key items into a clean Markdown table.",
    isPinned: false,
    sortOrder: 100,
  },
  {
    name: "Translate → Spanish",
    category: "translate",
    instruction:
      "Translate accurately into natural, idiomatic Spanish while preserving style, nuance, and Markdown structure.",
    targetLanguage: "Spanish",
    isPinned: false,
    sortOrder: 110,
  },
  {
    name: "Translate → French",
    category: "translate",
    instruction:
      "Translate accurately into natural, idiomatic French while preserving style, nuance, and Markdown structure.",
    targetLanguage: "French",
    isPinned: false,
    sortOrder: 120,
  },
  {
    name: "Translate → German",
    category: "translate",
    instruction:
      "Translate accurately into natural, idiomatic German while preserving style, nuance, and Markdown structure.",
    targetLanguage: "German",
    isPinned: false,
    sortOrder: 130,
  },
  {
    name: "Translate → Japanese",
    category: "translate",
    instruction:
      "Translate accurately into natural, idiomatic Japanese while preserving style, nuance, and Markdown structure.",
    targetLanguage: "Japanese",
    isPinned: false,
    sortOrder: 140,
  },
];

function rowToPrompt(row: Record<string, unknown>): WritingPromptItem {
  const cat = String(row.category || "edit");
  const validCat: WritingPromptItem["category"] =
    cat === "tone" || cat === "structure" || cat === "translate" || cat === "custom"
      ? cat
      : "edit";
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    name: String(row.name),
    category: validCat,
    instruction: String(row.instruction),
    targetLanguage: String(row.target_language || ""),
    isPinned: Number(row.is_pinned) === 1,
    isBuiltin: Number(row.is_builtin) === 1,
    sortOrder: Number(row.sort_order ?? 100),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function ensureDefaultWritingPrompts(workspaceId: string): void {
  const db = getDb();
  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM writing_prompts WHERE workspace_id = ?")
    .get(workspaceId) as unknown as { cnt: number };

  if (countRow.cnt > 0) return;

  const now = Date.now();
  const insert = db.prepare(
    `INSERT INTO writing_prompts
      (id, workspace_id, name, category, instruction, target_language, is_pinned, is_builtin, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  );

  for (const seed of BUILTIN_WRITING_PROMPTS) {
    insert.run(
      crypto.randomUUID(),
      workspaceId,
      seed.name,
      seed.category,
      seed.instruction,
      seed.targetLanguage || "",
      seed.isPinned ? 1 : 0,
      seed.sortOrder,
      now,
      now,
    );
  }
}

export function listWritingPrompts(workspaceId: string): WritingPromptItem[] {
  ensureDefaultWritingPrompts(workspaceId);
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM writing_prompts
       WHERE workspace_id = ?
       ORDER BY is_pinned DESC, sort_order ASC, created_at ASC`,
    )
    .all(workspaceId) as unknown as Array<Record<string, unknown>>;
  return rows.map(rowToPrompt);
}

export function createWritingPrompt(
  workspaceId: string,
  input: {
    name: string;
    category?: WritingPromptItem["category"];
    instruction: string;
    targetLanguage?: string;
    isPinned?: boolean;
  },
): WritingPromptItem {
  ensureDefaultWritingPrompts(workspaceId);
  const db = getDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  const name = input.name.trim().slice(0, 60);
  const instruction = input.instruction.trim().slice(0, 1500);
  const category = input.category || "custom";
  const targetLanguage = (input.targetLanguage || "").trim().slice(0, 48);
  const isPinned = input.isPinned ? 1 : 0;

  if (!name || !instruction) {
    throw new Error("Prompt name and instruction are required");
  }

  db.prepare(
    `INSERT INTO writing_prompts
      (id, workspace_id, name, category, instruction, target_language, is_pinned, is_builtin, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 50, ?, ?)`,
  ).run(id, workspaceId, name, category, instruction, targetLanguage, isPinned, now, now);

  const created = db
    .prepare("SELECT * FROM writing_prompts WHERE id = ?")
    .get(id) as unknown as Record<string, unknown>;
  return rowToPrompt(created);
}

export function updateWritingPrompt(
  workspaceId: string,
  id: string,
  patch: {
    name?: string;
    category?: WritingPromptItem["category"];
    instruction?: string;
    targetLanguage?: string;
    isPinned?: boolean;
  },
): WritingPromptItem | null {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM writing_prompts WHERE id = ? AND workspace_id = ?")
    .get(id, workspaceId) as unknown as Record<string, unknown> | undefined;
  if (!existing) return null;

  const nextName =
    patch.name !== undefined ? patch.name.trim().slice(0, 60) : String(existing.name);
  const nextCategory = patch.category ?? String(existing.category || "edit");
  const nextInstruction =
    patch.instruction !== undefined
      ? patch.instruction.trim().slice(0, 1500)
      : String(existing.instruction);
  const nextLang =
    patch.targetLanguage !== undefined
      ? patch.targetLanguage.trim().slice(0, 48)
      : String(existing.target_language || "");
  const nextPinned =
    patch.isPinned !== undefined ? (patch.isPinned ? 1 : 0) : Number(existing.is_pinned);

  if (!nextName || !nextInstruction) {
    throw new Error("Prompt name and instruction cannot be empty");
  }

  const now = Date.now();
  db.prepare(
    `UPDATE writing_prompts
     SET name = ?, category = ?, instruction = ?, target_language = ?, is_pinned = ?, updated_at = ?
     WHERE id = ? AND workspace_id = ?`,
  ).run(nextName, nextCategory, nextInstruction, nextLang, nextPinned, now, id, workspaceId);

  const updated = db
    .prepare("SELECT * FROM writing_prompts WHERE id = ?")
    .get(id) as unknown as Record<string, unknown>;
  return rowToPrompt(updated);
}

export function deleteWritingPrompt(workspaceId: string, id: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM writing_prompts WHERE id = ? AND workspace_id = ?")
    .run(id, workspaceId);
  return Number(res.changes) > 0;
}

export function getWritingProfile(workspaceId: string): WritingProfileItem {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM writing_profiles WHERE workspace_id = ?")
    .get(workspaceId) as unknown as Record<string, unknown> | undefined;

  if (!row) {
    return {
      workspaceId,
      styleGuide: "none",
      tone: "clear",
      voiceRules: "",
      glossary: [],
      defaultDiffLevel: "word",
      updatedAt: 0,
    };
  }

  let glossary: WritingGlossaryEntry[] = [];
  try {
    const parsed = JSON.parse(String(row.glossary_json || "[]"));
    if (Array.isArray(parsed)) {
      glossary = parsed
        .filter((item) => item && typeof item.term === "string")
        .map((item) => ({
          term: String(item.term).trim(),
          avoid: String(item.avoid || "").trim(),
          note: typeof item.note === "string" ? item.note.trim() : undefined,
        }));
    }
  } catch {
    glossary = [];
  }

  const sg = String(row.style_guide || "none");
  const validStyleGuide: WritingProfileItem["styleGuide"] =
    sg in STYLE_GUIDE_DESCRIPTIONS
      ? (sg as WritingProfileItem["styleGuide"])
      : "none";

  const dl = String(row.default_diff_level || "word");
  const validDiff: DiffGranularity =
    dl === "sentence" || dl === "char" ? dl : "word";

  return {
    workspaceId,
    styleGuide: validStyleGuide,
    tone: String(row.tone || "clear"),
    voiceRules: String(row.voice_rules || ""),
    glossary,
    defaultDiffLevel: validDiff,
    updatedAt: Number(row.updated_at || 0),
  };
}

export function saveWritingProfile(
  workspaceId: string,
  input: Partial<Omit<WritingProfileItem, "workspaceId" | "updatedAt">>,
): WritingProfileItem {
  const current = getWritingProfile(workspaceId);
  const nextStyleGuide: WritingProfileItem["styleGuide"] =
    input.styleGuide && input.styleGuide in STYLE_GUIDE_DESCRIPTIONS
      ? input.styleGuide
      : current.styleGuide;
  const nextTone = (input.tone ?? current.tone).trim().slice(0, 64) || "clear";
  const nextVoiceRules = (input.voiceRules ?? current.voiceRules).slice(0, 2000);
  const nextDiffLevel: DiffGranularity =
    input.defaultDiffLevel === "word" ||
    input.defaultDiffLevel === "sentence" ||
    input.defaultDiffLevel === "char"
      ? input.defaultDiffLevel
      : current.defaultDiffLevel;
  const nextGlossary: WritingGlossaryEntry[] = Array.isArray(input.glossary)
    ? input.glossary
        .filter((g) => g && typeof g.term === "string" && g.term.trim())
        .slice(0, 100)
        .map((g) => ({
          term: g.term.trim().slice(0, 80),
          avoid: (g.avoid || "").trim().slice(0, 160),
          note: g.note ? g.note.trim().slice(0, 160) : undefined,
        }))
    : current.glossary;

  const now = Date.now();
  const db = getDb();
  db.prepare(
    `INSERT INTO writing_profiles
      (workspace_id, style_guide, tone, voice_rules, glossary_json, default_diff_level, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id) DO UPDATE SET
       style_guide = excluded.style_guide,
       tone = excluded.tone,
       voice_rules = excluded.voice_rules,
       glossary_json = excluded.glossary_json,
       default_diff_level = excluded.default_diff_level,
       updated_at = excluded.updated_at`,
  ).run(
    workspaceId,
    nextStyleGuide,
    nextTone,
    nextVoiceRules,
    JSON.stringify(nextGlossary),
    nextDiffLevel,
    now,
  );

  return getWritingProfile(workspaceId);
}

/**
 * Format the workspace writing profile (style guide, voice memory, glossary) into a
 * structured instruction block injected into AI rewrite prompts.
 */
export function buildWritingProfilePromptContext(profile: WritingProfileItem): string {
  const lines: string[] = [];
  const sg = STYLE_GUIDE_DESCRIPTIONS[profile.styleGuide];
  if (sg && sg.rules) {
    lines.push(`Style Guide (${sg.label}): ${sg.rules}`);
  }
  if (profile.tone && profile.tone !== "clear") {
    lines.push(`Preferred Default Tone: ${profile.tone}`);
  }
  if (profile.voiceRules.trim()) {
    lines.push(`Custom Writing Memory / Voice Rules:\n${profile.voiceRules.trim()}`);
  }
  if (profile.glossary.length > 0) {
    const terms = profile.glossary
      .map(
        (g) =>
          `- Prefer "${g.term}"${g.avoid ? ` instead of "${g.avoid}"` : ""}${g.note ? ` (${g.note})` : ""}`,
      )
      .join("\n");
    lines.push(`Terminology Glossary (enforce consistently):\n${terms}`);
  }
  return lines.join("\n\n");
}
