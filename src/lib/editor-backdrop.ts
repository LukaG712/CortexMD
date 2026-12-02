export interface FindMatchRange {
  start: number;
  end: number;
}

export interface FindOptions {
  caseSensitive?: boolean;
  regex?: boolean;
}

/** Find all match ranges in text for in-document Find & Replace. */
export function findMatchesInText(
  text: string,
  query: string,
  options: FindOptions = {},
): FindMatchRange[] {
  if (!query) return [];
  const matches: FindMatchRange[] = [];
  const flags = options.caseSensitive ? "g" : "gi";

  let re: RegExp;
  try {
    const pattern = options.regex
      ? query
      : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    re = new RegExp(pattern, flags);
  } catch {
    return [];
  }

  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(text)) !== null && guard < 5000) {
    guard++;
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    matches.push({ start: m.index, end: m.index + m[0].length });
  }
  return matches;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Find the start and end character offsets of the paragraph containing `cursorOffset`
 * (delimited by blank lines `\n\n`).
 */
export function getActiveParagraphBounds(
  text: string,
  cursorOffset: number,
): { start: number; end: number } {
  const clamped = Math.max(0, Math.min(text.length, cursorOffset));
  // Search backwards for double newline
  let start = 0;
  const prevBreak = text.lastIndexOf("\n\n", Math.max(0, clamped - 1));
  if (prevBreak !== -1) {
    start = prevBreak + 2;
  }
  const nextBreak = text.indexOf("\n\n", clamped);
  const end = nextBreak === -1 ? text.length : nextBreak;
  return { start, end };
}

/**
 * Style a single line of Markdown WITHOUT changing character widths or wrapping metrics
 * (no font-size jumps) so a transparent <textarea> overlay stays pixel-aligned with the caret.
 */
function renderStyledMarkdownLine(line: string, isCursorLine: boolean): string {
  // Headings (#, ##, ###)
  const headingMatch = /^(#{1,6})(\s+)(.*)$/.exec(line);
  if (headingMatch) {
    const markerCls = isCursorLine ? "" : "zen-md-marker";
    return `<span class="${markerCls}">${escapeHtml(headingMatch[1])}</span>${escapeHtml(
      headingMatch[2],
    )}<span class="zen-md-heading">${styleInlineMarkdown(headingMatch[3], isCursorLine)}</span>`;
  }

  // Blockquote
  const quoteMatch = /^(>\s?)(.*)$/.exec(line);
  if (quoteMatch) {
    return `<span class="zen-md-marker">${escapeHtml(quoteMatch[1])}</span><span class="zen-md-quote">${styleInlineMarkdown(
      quoteMatch[2],
      isCursorLine,
    )}</span>`;
  }

  // Task / Bullet list prefix
  const listMatch = /^(\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+))(.*)$/.exec(line);
  if (listMatch) {
    return `<span class="zen-md-marker">${escapeHtml(listMatch[1])}</span>${styleInlineMarkdown(
      listMatch[2],
      isCursorLine,
    )}`;
  }

  // Horizontal rule (---, ***, ___)
  if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
    return `<span class="zen-md-marker">${escapeHtml(line)}</span>`;
  }

  return styleInlineMarkdown(line, isCursorLine);
}

function styleInlineMarkdown(text: string, isCursorLine: boolean): string {
  const markerCls = isCursorLine ? "" : "zen-md-marker";
  const escaped = escapeHtml(text);

  return escaped
    // Inline code `code`
    .replace(
      /(`)([^`]+)(`)/g,
      `<span class="${markerCls}">$1</span><span class="zen-md-code">$2</span><span class="${markerCls}">$3</span>`,
    )
    // Bold **text**
    .replace(
      /(\*\*)([^*]+)(\*\*)/g,
      `<span class="${markerCls}">$1</span><span class="zen-md-bold">$2</span><span class="${markerCls}">$3</span>`,
    )
    // Italic *text* (avoid matching inside **)
    .replace(
      /(^|[^*])(\*)([^*]+)(\*)(?!\*)/g,
      `$1<span class="${markerCls}">$2</span><span class="zen-md-italic">$3</span><span class="${markerCls}">$4</span>`,
    )
    // Markdown links [label](url)
    .replace(
      /(\[)([^\]]+)(\]\()([^)]+)(\))/g,
      `<span class="${markerCls}">$1</span><span class="underline underline-offset-2">$2</span><span class="${markerCls}">$3$4$5</span>`,
    )
    // WikiLinks [[Note]]
    .replace(
      /(\[\[)([^\]]+)(\]\])/g,
      `<span class="${markerCls}">$1</span><span class="underline underline-offset-2">$2</span><span class="${markerCls}">$3</span>`,
    );
}

function renderChunkWithFindMarks(
  text: string,
  chunkOffset: number,
  matches: FindMatchRange[],
  activeMatchIndex: number,
  liveSyntax: boolean,
  cursorLineIdx: number,
  chunkStartLineIdx: number,
): string {
  // Fast path: no find matches inside this chunk
  const chunkEnd = chunkOffset + text.length;
  const relevant = matches
    .map((m, idx) => ({ ...m, idx }))
    .filter((m) => m.end > chunkOffset && m.start < chunkEnd);

  if (relevant.length === 0) {
    if (!liveSyntax) return escapeHtml(text);
    const lines = text.split("\n");
    return lines
      .map((line, i) => renderStyledMarkdownLine(line, chunkStartLineIdx + i === cursorLineIdx))
      .join("\n");
  }

  // Render exact find highlights cleanly
  let html = "";
  let pos = chunkOffset;
  for (const m of relevant) {
    const segStart = Math.max(m.start, chunkOffset);
    const segEnd = Math.min(m.end, chunkEnd);
    if (segStart > pos) {
      html += escapeHtml(text.slice(pos - chunkOffset, segStart - chunkOffset));
    }
    const cls = m.idx === activeMatchIndex ? "zen-find-mark-active" : "zen-find-mark";
    html += `<mark class="${cls}">${escapeHtml(
      text.slice(segStart - chunkOffset, segEnd - chunkOffset),
    )}</mark>`;
    pos = segEnd;
  }
  if (pos < chunkEnd) {
    html += escapeHtml(text.slice(pos - chunkOffset));
  }
  return html;
}

/**
 * Build synchronized HTML backdrop for the Zen Writing textarea, combining:
 * - True Paragraph Focus Mode (dims non-active paragraphs to 25% opacity)
 * - Live Markdown Typography & Syntax Dimming (zero font-size shift -> zero caret drift)
 * - In-Note Find & Replace Highlights
 */
export function buildEditorBackdropHtml(input: {
  text: string;
  cursorOffset: number;
  cursorLineIndex: number;
  focusParagraph: boolean;
  liveSyntax: boolean;
  findMatches: FindMatchRange[];
  activeMatchIndex: number;
}): string {
  const {
    text,
    cursorOffset,
    cursorLineIndex,
    focusParagraph,
    liveSyntax,
    findMatches,
    activeMatchIndex,
  } = input;

  if (!text) return "\n";

  if (!focusParagraph) {
    return (
      renderChunkWithFindMarks(
        text,
        0,
        findMatches,
        activeMatchIndex,
        liveSyntax,
        cursorLineIndex,
        0,
      ) + "\n"
    );
  }

  const active = getActiveParagraphBounds(text, cursorOffset);
  const before = text.slice(0, active.start);
  const mid = text.slice(active.start, active.end);
  const after = text.slice(active.end);

  const beforeLines = before ? before.split("\n").length - 1 : 0;
  const midLines = mid ? mid.split("\n").length - 1 : 0;

  let html = "";
  if (before) {
    html += `<span class="zen-backdrop-para-dim">${renderChunkWithFindMarks(
      before,
      0,
      findMatches,
      activeMatchIndex,
      liveSyntax,
      cursorLineIndex,
      0,
    )}</span>`;
  }
  html += `<span class="zen-backdrop-para-active">${renderChunkWithFindMarks(
    mid,
    active.start,
    findMatches,
    activeMatchIndex,
    liveSyntax,
    cursorLineIndex,
    beforeLines,
  )}</span>`;
  if (after) {
    html += `<span class="zen-backdrop-para-dim">${renderChunkWithFindMarks(
      after,
      active.end,
      findMatches,
      activeMatchIndex,
      liveSyntax,
      cursorLineIndex,
      beforeLines + midLines,
    )}</span>`;
  }
  return html + "\n";
}
