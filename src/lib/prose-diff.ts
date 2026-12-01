import {
  DiffGranularity,
  ProseDiffHunk,
  ProseDiffResult,
  ProseDiffToken,
  WritingGlossaryEntry,
  WritingMetrics,
} from "./types";

/**
 * Tokenize prose according to writer-focused granularity:
 * - "char": individual characters (best for typo/punctuation review)
 * - "word": words, whitespace, and punctuation preserved verbatim
 * - "sentence": sentence and newline blocks (best for structural rewrites)
 */
export function tokenizeForProseDiff(
  text: string,
  granularity: DiffGranularity,
): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!normalized) return [];

  if (granularity === "char") {
    return Array.from(normalized);
  }

  if (granularity === "sentence") {
    // Split on newlines or after sentence-ending punctuation followed by whitespace,
    // preserving exact separators so reconstructing tokens reproduces the exact string.
    const rawParts = normalized.split(/(\n+|(?<=[.!?]["”’)\]]?)\s+)/);
    const tokens: string[] = [];
    for (let i = 0; i < rawParts.length; i++) {
      const part = rawParts[i];
      if (!part) continue;
      if (/^\n+$/.test(part)) {
        tokens.push(part);
      } else if (/^\s+$/.test(part) && tokens.length > 0 && !/^\n+$/.test(tokens[tokens.length - 1])) {
        tokens[tokens.length - 1] += part;
      } else {
        tokens.push(part);
      }
    }
    return tokens;
  }

  // Default: "word" granularity — keeps words, Markdown symbols, punctuation, and whitespace tokens
  const matches = normalized.match(/\n+|[ \t]+|[A-Za-z0-9_''’\-]+|[^\sA-Za-z0-9_''’\-]+/g);
  return matches ? Array.from(matches) : [normalized];
}

interface RawOp {
  type: "equal" | "delete" | "insert";
  text: string;
}

/**
 * Compute LCS diff over token arrays with graceful fallback for very large token lists
 * so interactive typing / switching diff levels stays instant (<15ms).
 */
function diffTokenArrays(a: string[], b: string[]): RawOp[] {
  // Trim common prefix and suffix first for massive speedups on local edits
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const ops: RawOp[] = [];
  if (prefix > 0) {
    ops.push({ type: "equal", text: a.slice(0, prefix).join("") });
  }

  if (midA.length === 0 && midB.length === 0) {
    // identical
  } else if (midA.length === 0) {
    ops.push({ type: "insert", text: midB.join("") });
  } else if (midB.length === 0) {
    ops.push({ type: "delete", text: midA.join("") });
  } else if (midA.length * midB.length > 900_000) {
    // Paragraph/line-aligned refinement so even long documents get surgical word/char diffs
    const aLines = midA.join("").split(/(\n)/);
    const bLines = midB.join("").split(/(\n)/);
    if (aLines.length === bLines.length && aLines.length <= 2000) {
      for (let idx = 0; idx < aLines.length; idx++) {
        if (aLines[idx] === bLines[idx]) {
          ops.push({ type: "equal", text: aLines[idx] });
        } else {
          const subA = tokenizeForProseDiff(aLines[idx], "word");
          const subB = tokenizeForProseDiff(bLines[idx], "word");
          if (subA.length * subB.length <= 250_000) {
            ops.push(...runLcs(subA, subB));
          } else {
            ops.push({ type: "delete", text: aLines[idx] });
            ops.push({ type: "insert", text: bLines[idx] });
          }
        }
      }
    } else if (aLines.length * bLines.length <= 400_000) {
      ops.push(...runLcs(aLines, bLines));
    } else {
      ops.push({ type: "delete", text: midA.join("") });
      ops.push({ type: "insert", text: midB.join("") });
    }
  } else {
    ops.push(...runLcs(midA, midB));
  }

  if (suffix > 0) {
    ops.push({ type: "equal", text: a.slice(a.length - suffix).join("") });
  }

  return coalesceOps(ops);
}

function runLcs(a: string[], b: string[]): RawOp[] {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);

  for (let i = n - 1; i >= 0; i--) {
    const rowOff = i * width;
    const nextRowOff = (i + 1) * width;
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
      } else {
        const down = dp[nextRowOff + j];
        const right = dp[rowOff + j + 1];
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }

  const raw: RawOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ type: "equal", text: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
      raw.push({ type: "delete", text: a[i] });
      i++;
    } else {
      raw.push({ type: "insert", text: b[j] });
      j++;
    }
  }
  while (i < n) {
    raw.push({ type: "delete", text: a[i++] });
  }
  while (j < m) {
    raw.push({ type: "insert", text: b[j++] });
  }
  return raw;
}

function coalesceOps(ops: RawOp[]): RawOp[] {
  const merged: RawOp[] = [];
  for (const op of ops) {
    if (!op.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === op.type) {
      prev.text += op.text;
    } else {
      merged.push({ ...op });
    }
  }
  return merged;
}

/**
 * Compute writer-friendly inline tracked-changes diff grouped into actionable hunks.
 * Adjacent delete+insert pairs (or tiny whitespace-only bridges between edits in word/char mode)
 * are grouped cleanly into single Review Hunks so writers can accept/reject cohesive edits.
 */
export function computeProseDiff(
  original: string,
  revised: string,
  granularity: DiffGranularity = "word",
): ProseDiffResult {
  const aTokens = tokenizeForProseDiff(original, granularity);
  const bTokens = tokenizeForProseDiff(revised, granularity);
  const rawOps = diffTokenArrays(aTokens, bTokens);

  const tokens: ProseDiffToken[] = [];
  const hunks: ProseDiffHunk[] = [];

  let i = 0;
  while (i < rawOps.length) {
    const op = rawOps[i];
    if (op.type === "equal") {
      tokens.push({ type: "equal", text: op.text });
      i++;
      continue;
    }

    // Group contiguous non-equal ops (delete/insert) into a single hunk
    const hunkId = `hunk-${hunks.length + 1}`;
    let origText = "";
    let revText = "";
    while (i < rawOps.length && rawOps[i].type !== "equal") {
      if (rawOps[i].type === "delete") {
        origText += rawOps[i].text;
      } else if (rawOps[i].type === "insert") {
        revText += rawOps[i].text;
      }
      i++;
    }

    // Emit deleted text before inserted text for clean tracked-changes reading order
    if (origText) {
      tokens.push({ type: "delete", text: origText, hunkId });
    }
    if (revText) {
      tokens.push({ type: "insert", text: revText, hunkId });
    }

    const kind: ProseDiffHunk["kind"] =
      origText && revText ? "replace" : revText ? "insert" : "delete";

    hunks.push({
      id: hunkId,
      kind,
      original: origText,
      revised: revText,
    });
  }

  let addedWords = 0;
  let removedWords = 0;
  for (const h of hunks) {
    if (h.revised.trim()) {
      addedWords += h.revised.trim().split(/\s+/).filter(Boolean).length;
    }
    if (h.original.trim()) {
      removedWords += h.original.trim().split(/\s+/).filter(Boolean).length;
    }
  }

  return {
    granularity,
    tokens,
    hunks,
    stats: {
      totalHunks: hunks.length,
      addedWords,
      removedWords,
    },
  };
}

/**
 * Reconstruct final Markdown text given per-hunk accept/reject decisions.
 * Unresolved ("pending") hunks default to `defaultUnresolved` ("accept" or "reject").
 */
export function applyProseDiffDecisions(
  diff: ProseDiffResult,
  decisions: Record<string, "accepted" | "rejected">,
  defaultUnresolved: "accept" | "reject" = "accept",
): string {
  const parts: string[] = [];
  for (const token of diff.tokens) {
    if (token.type === "equal") {
      parts.push(token.text);
      continue;
    }
    const decision = token.hunkId ? decisions[token.hunkId] : undefined;
    const isAccepted =
      decision === "accepted" ||
      (decision === undefined && defaultUnresolved === "accept");

    if (token.type === "insert" && isAccepted) {
      parts.push(token.text);
    } else if (token.type === "delete" && !isAccepted) {
      parts.push(token.text);
    }
  }
  return parts.join("");
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

/**
 * Compute calm, real-time writing metrics & glossary consistency hints for the Zen status bar.
 */
export function computeWritingMetrics(
  rawMarkdown: string,
  glossary: WritingGlossaryEntry[] = [],
): WritingMetrics {
  const withoutFm = rawMarkdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const plain = withoutFm
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[\[[^\]]+\]\]/g, " ")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const charCount = withoutFm.length;
  const sentences = plain
    ? plain
        .split(/[.!?]+(?:\s+|$)/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    : [];
  const sentenceCount = Math.max(sentences.length, wordCount > 0 ? 1 : 0);
  const paragraphCount = withoutFm
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean).length;

  const readingTimeMin = wordCount === 0 ? 0 : Math.max(1, Math.ceil(wordCount / 225));
  const avgSentenceLength =
    sentenceCount > 0 ? Math.round((wordCount / sentenceCount) * 10) / 10 : 0;

  let readabilityScore = 100;
  let readabilityLabel = "Ready";
  if (wordCount >= 10) {
    const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
    const fk =
      206.835 - 1.015 * (wordCount / sentenceCount) - 84.6 * (syllables / wordCount);
    readabilityScore = Math.max(0, Math.min(100, Math.round(fk)));
    if (readabilityScore >= 75) readabilityLabel = "Crisp & Clear";
    else if (readabilityScore >= 60) readabilityLabel = "Accessible";
    else if (readabilityScore >= 45) readabilityLabel = "Editorial";
    else readabilityLabel = "Dense / Academic";
  }

  // Terminology glossary check
  const glossaryAlerts: Array<{ preferred: string; found: string; count: number }> = [];
  for (const entry of glossary) {
    if (!entry.avoid?.trim() || !entry.term?.trim()) continue;
    const avoidedTerms = entry.avoid
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const avoid of avoidedTerms) {
      const escaped = avoid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\b${escaped}\\b`, "gi");
      const matches = withoutFm.match(re);
      if (matches && matches.length > 0) {
        glossaryAlerts.push({
          preferred: entry.term.trim(),
          found: avoid,
          count: matches.length,
        });
      }
    }
  }

  return {
    wordCount,
    charCount,
    sentenceCount,
    paragraphCount,
    readingTimeMin,
    avgSentenceLength,
    readabilityScore,
    readabilityLabel,
    glossaryAlerts,
  };
}
