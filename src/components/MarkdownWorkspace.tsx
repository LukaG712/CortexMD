"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { marked, Renderer } from "marked";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bold,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cloud,
  Code,
  Columns2,
  Copy,
  Download,
  Eye,
  Feather,
  GitCompareArrows,
  Heading1,
  Heading2,
  History,
  Italic,
  Link2,
  ListTree,
  MoreHorizontal,
  Network,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Quote,
  Replace,
  RotateCcw,
  Save,
  Search,
  Cpu,
  HardDrive,
  MessageSquareQuote,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Timer,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { InlineDiffReview } from "./InlineDiffReview";
import { KnowledgeGraph } from "./KnowledgeGraph";
import { buildEditorBackdropHtml, findMatchesInText } from "@/lib/editor-backdrop";
import { getZenFontOption } from "@/lib/fonts";
import { computeWritingMetrics } from "@/lib/prose-diff";
import { renderMathExpressions, renderMermaidToSvg } from "@/lib/render-rich";
import {
  BacklinkItem,
  ConflictState,
  CortexQueryResultItem,
  CritiqueCommentItem,
  DiffGranularity,
  GDriveSyncLinkItem,
  GraphData,
  HeadingItem,
  NoteDetail,
  NoteSummary,
  OutgoingLinkItem,
  ProviderId,
  ProviderStatusItem,
  RelatedNoteItem,
  TransclusionEntry,
  UnlinkedMentionItem,
  VersionItem,
  WritingProfileItem,
  WritingPromptItem,
  ZenTypographySettings,
} from "@/lib/types";

interface InlineRewriteResult {
  replacementText: string;
  diffPreview: string;
  diffLevel?: DiffGranularity;
  providerUsed?: string;
  fallbackWarning?: string;
}

interface MarkdownWorkspaceProps {
  workspaceSlug: string;
  workspaceNotes: NoteSummary[];
  openTabs: Array<{ id: string; title: string; relPath: string }>;
  activeNote: NoteDetail | null;
  draftContent: string;
  dirty: boolean;
  saving: boolean;
  lastSavedAt: number | null;
  headings: HeadingItem[];
  outgoingLinks: OutgoingLinkItem[];
  backlinks: BacklinkItem[];
  unlinkedMentions: UnlinkedMentionItem[];
  relatedNotes: RelatedNoteItem[];
  versions: VersionItem[];
  localGraph: GraphData;
  transclusions?: Record<string, TransclusionEntry>;
  queryResults?: Record<string, CortexQueryResultItem>;
  highlightLines: { start: number; end: number } | null;
  conflict: ConflictState | null;
  typography: ZenTypographySettings;
  writingPrompts: WritingPromptItem[];
  writingProfile: WritingProfileItem | null;
  noteGDriveLink: GDriveSyncLinkItem | null;
  providers?: ProviderStatusItem[];
  selectedProviderId?: ProviderId;
  onSelectProviderId?: (id: ProviderId) => void;
  localFileBanner?: { filePath: string; onClose: () => void } | null;
  onClearHighlight: () => void;
  onSelectTab: (noteId: string) => void;
  onCloseTab: (noteId: string) => void;
  onChangeDraft: (nextContent: string) => void;
  onSaveNow: (forceOverwrite?: boolean) => void;
  onToggleFavorite: () => void;
  onTogglePin: () => void;
  onTrashNote: () => void;
  onRenameNote?: (newRelPath: string) => Promise<void>;
  onInlineRewrite?: (payload: {
    selectedText: string;
    instruction: string;
    noteRelPath: string;
    diffLevel?: DiffGranularity;
    scope?: "selection" | "document";
    targetLanguage?: string;
    providerId?: ProviderId;
    onStreamChunk?: (partial: string) => void;
  }) => Promise<InlineRewriteResult>;
  onRequestCritique?: (payload: {
    markdown: string;
    noteRelPath: string;
    providerId?: ProviderId;
  }) => Promise<{
    comments: CritiqueCommentItem[];
    providerUsed?: string;
    fallbackWarning?: string;
  }>;
  onUploadAttachment: (file: File) => Promise<string | null>;
  onOpenNoteById: (noteId: string, line?: number) => void;
  onOpenOrCreateWikiLink: (targetName: string) => void;
  onLinkMention: (mention: UnlinkedMentionItem) => Promise<void>;
  onRestoreVersion: (versionId: string) => Promise<void>;
  onResolveConflict: (
    choice: "server" | "local" | "merge",
    mergedContent?: string,
  ) => void;
  onToggleCheckboxLine: (lineNumber: number) => Promise<void>;
  onAskAiAboutNote: () => void;
  onOpenWritingStudio: () => void;
  onOpenDriveExport: (tab?: "export" | "gdrive") => void;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeHtmlOutput(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?(iframe|object|embed|form)[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/href\s*=\s*["']\s*javascript:[^"']*["']/gi, 'href="#"');
}

function stripFrontmatter(md: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(md);
  return m ? md.slice(m[0].length) : md;
}

function upsertTagInMarkdown(
  raw: string,
  tagToAdd?: string,
  tagToRemove?: string,
): string {
  const cleanTag = (t: string) => t.replace(/^#/, "").trim().toLowerCase();
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(raw);

  const parseExistingTags = (fmBlock: string): string[] => {
    const inlineMatch = /^tags:\s*\[([^\]]*)\]/m.exec(fmBlock);
    if (inlineMatch) {
      return inlineMatch[1]
        .split(",")
        .map((s) => cleanTag(s.replace(/["']/g, "")))
        .filter(Boolean);
    }
    const listMatch = /^tags:\s*\r?\n((?:\s*-\s+.*\r?\n?)*)/m.exec(fmBlock);
    if (listMatch) {
      return listMatch[1]
        .split(/\r?\n/)
        .map((l) => cleanTag(l.replace(/^\s*-\s+/, "")))
        .filter(Boolean);
    }
    return [];
  };

  if (!fmMatch) {
    if (!tagToAdd) return raw;
    const t = cleanTag(tagToAdd);
    if (!t) return raw;
    return `---\ntype: note\ntags: [${t}]\n---\n\n${raw}`;
  }

  let fmBody = fmMatch[1];
  const tags = parseExistingTags(fmBody);
  const nextSet = new Set(tags);
  if (tagToAdd && cleanTag(tagToAdd)) nextSet.add(cleanTag(tagToAdd));
  if (tagToRemove) nextSet.delete(cleanTag(tagToRemove));
  const newTagsLine = `tags: [${Array.from(nextSet).join(", ")}]`;

  if (/^tags:\s*\[[^\]]*\]/m.test(fmBody)) {
    fmBody = fmBody.replace(/^tags:\s*\[[^\]]*\]/m, newTagsLine);
  } else if (/^tags:\s*\r?\n(?:\s*-\s+.*\r?\n?)*/m.test(fmBody)) {
    fmBody = fmBody.replace(/^tags:\s*\r?\n(?:\s*-\s+.*\r?\n?)*/m, `${newTagsLine}\n`);
  } else {
    fmBody = `${fmBody.trimEnd()}\n${newTagsLine}`;
  }

  const after = raw.slice(fmMatch[0].length);
  return `---\n${fmBody.trimEnd()}\n---\n${after.startsWith("\n") ? after : `\n${after}`}`;
}

const MEDIA_EMBED_RE =
  /\.(png|jpe?g|gif|webp|svg|pdf|mp3|mp4|wav|m4a|ogg|webm|avif)$/i;

const REWRITE_PRESETS = [
  { label: "Tighten", instruction: "Make concise and tighten wording" },
  { label: "Bullets", instruction: "Convert into clean bullet points" },
  { label: "Checklist", instruction: "Convert into actionable checklist tasks" },
  { label: "Table", instruction: "Format key items into a Markdown table" },
  { label: "Expand", instruction: "Expand with supporting details and next steps" },
  { label: "Polish", instruction: "Polish grammar, clarity, and Markdown formatting" },
];

function splitFrontmatterSection(raw: string): {
  rawFmWithNewline: string;
  fmLineCount: number;
  bodyAfterFm: string;
} | null {
  const m = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!m) return null;
  const rawFmWithNewline = m[0];
  const fmLineCount = rawFmWithNewline.endsWith("\n")
    ? rawFmWithNewline.split(/\r?\n/).length - 1
    : rawFmWithNewline.split(/\r?\n/).length;
  return {
    rawFmWithNewline,
    fmLineCount,
    bodyAfterFm: raw.slice(rawFmWithNewline.length),
  };
}

function parseFrontmatterEntries(raw: string): Array<{ key: string; value: string }> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!m) return [];
  const rows: Array<{ key: string; value: string }> = [];
  const lines = m[1].split(/\r?\n/);
  for (const line of lines) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].trim();
    if (key.toLowerCase() === "tags") continue;
    const val = kv[2].trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    rows.push({ key, value: val });
  }
  return rows;
}

function upsertFrontmatterProperty(
  raw: string,
  keyInput: string,
  valueInput: string | null,
): string {
  const key = keyInput.trim().replace(/[^A-Za-z0-9_-]/g, "_");
  if (!key) return raw;

  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(raw);
  if (!fmMatch) {
    if (valueInput === null) return raw;
    return `---\n${key}: ${valueInput}\n---\n\n${raw}`;
  }

  const lines = fmMatch[1].split(/\r?\n/);
  const re = new RegExp(`^${key}\\s*:`);
  let found = false;
  const nextLines: string[] = [];

  for (const line of lines) {
    if (re.test(line)) {
      found = true;
      if (valueInput !== null) {
        nextLines.push(`${key}: ${valueInput}`);
      }
    } else {
      nextLines.push(line);
    }
  }
  if (!found && valueInput !== null) {
    nextLines.push(`${key}: ${valueInput}`);
  }

  const after = raw.slice(fmMatch[0].length);
  return `---\n${nextLines.join("\n").trimEnd()}\n---\n${after.startsWith("\n") ? after : `\n${after}`}`;
}

function renderQueryCardHtml(queryText: string, result?: CortexQueryResultItem): string {
  if (!result) {
    return `<div class="my-3 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 text-xs text-zinc-400"><div class="font-semibold text-emerald-400 mb-1">Cortex Query Block (Save note to refresh)</div><pre class="m-0 text-[11px]">${escapeHtml(queryText)}</pre></div>`;
  }
  if (result.view === "tasks") {
    const items = result.tasks
      .map(
        (t) =>
          `<div class="flex items-center justify-between gap-2 py-1 border-b border-zinc-800/60 last:border-b-0"><span class="${t.completed ? "line-through text-zinc-500" : "text-zinc-200"}">${t.completed ? "☑" : "☐"} ${t.priority ? `[#${escapeHtml(t.priority)}] ` : ""}${escapeHtml(t.text)}</span><a href="#" data-query-note-id="${escapeHtml(t.noteId)}" data-query-line="${t.lineNumber}" class="text-[11px] font-mono text-emerald-400 hover:underline shrink-0">${escapeHtml(t.relPath)}#L${t.lineNumber}</a></div>`,
      )
      .join("");
    return `<div class="my-3 rounded-xl border border-emerald-500/30 bg-[#0d1016] overflow-hidden"><div class="px-3 py-1.5 bg-emerald-500/10 border-b border-emerald-500/20 text-[11px] font-semibold text-emerald-300 flex justify-between"><span>Cortex Query (Tasks)</span><span>${result.totalMatched} match(es)</span></div><div class="p-3 text-xs">${items || '<em class="text-zinc-500">No matching tasks.</em>'}</div></div>`;
  }
  if (result.view === "list") {
    const items = result.rows
      .map(
        (r) =>
          `<li class="py-0.5"><a href="#" data-query-note-id="${escapeHtml(r.noteId)}" class="text-emerald-400 hover:underline font-medium">${escapeHtml(r.title)}</a> <span class="text-[11px] text-zinc-500 font-mono">(${escapeHtml(r.relPath)})</span></li>`,
      )
      .join("");
    return `<div class="my-3 rounded-xl border border-emerald-500/30 bg-[#0d1016] overflow-hidden"><div class="px-3 py-1.5 bg-emerald-500/10 border-b border-emerald-500/20 text-[11px] font-semibold text-emerald-300 flex justify-between"><span>Cortex Query (List)</span><span>${result.totalMatched} match(es)</span></div><div class="p-3 text-xs"><ul class="m-0 pl-4">${items || '<li class="text-zinc-500">No matching notes.</li>'}</ul></div></div>`;
  }

  const ths = result.fields.map((f) => `<th>${escapeHtml(f)}</th>`).join("");
  const trs = result.rows
    .map((r) => {
      const tds = result.fields
        .map((f) => {
          const val = r.values[f] || "—";
          if (f.toLowerCase() === "title") {
            return `<td><a href="#" data-query-note-id="${escapeHtml(r.noteId)}" class="text-emerald-400 hover:underline font-medium">${escapeHtml(val)}</a></td>`;
          }
          return `<td>${escapeHtml(val)}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<div class="my-3 rounded-xl border border-emerald-500/30 bg-[#0d1016] overflow-hidden"><div class="px-3 py-1.5 bg-emerald-500/10 border-b border-emerald-500/20 text-[11px] font-semibold text-emerald-300 flex justify-between"><span>Cortex Query (Table)</span><span>${result.totalMatched} match(es)</span></div><div class="overflow-x-auto"><table class="m-0 w-full"><thead><tr>${ths}</tr></thead><tbody>${trs || `<tr><td colspan="${result.fields.length}" class="text-zinc-500">No matching notes.</td></tr>`}</tbody></table></div></div>`;
}

function renderMarkdownFragment(
  rawMd: string,
  workspaceSlug: string,
  transclusions?: Record<string, TransclusionEntry>,
  queryResults?: Record<string, CortexQueryResultItem>,
): string {
  let body = stripFrontmatter(rawMd);

  // Protect fenced code blocks & inline code spans while expanding ![[...]] and [[...]]
  const codeTokens: string[] = [];
  const mask = (raw: string) => {
    const token = `@@CMFRAG_${codeTokens.length}@@`;
    codeTokens.push(raw);
    return token;
  };
  body = body.replace(/(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2(?=\n|$)/g, (m) => mask(m));
  body = body.replace(/`[^`\n]+`/g, (m) => mask(m));

  // Resolve ![[...]] media embeds vs note/heading transclusions
  body = body.replace(
    /!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
    (_m, target: string, alt?: string) => {
      const clean = target.trim();
      if (MEDIA_EMBED_RE.test(clean)) {
        const url = `/api/attachments?workspaceSlug=${encodeURIComponent(workspaceSlug)}&path=${encodeURIComponent(clean)}`;
        return `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt || clean)}" />`;
      }

      if (!transclusions) {
        return `<a href="#" class="wikilink-chip" data-wikilink="${escapeHtml(clean.split("#")[0].trim())}">${escapeHtml(clean)}</a>`;
      }

      const keyLower = clean.toLowerCase();
      const entry =
        transclusions[clean] ||
        Object.values(transclusions).find((t) => t.raw.toLowerCase() === keyLower);
      const baseTarget = clean.split("#")[0].trim();

      if (!entry || !entry.found || !entry.content.trim()) {
        const msg = entry?.heading
          ? `Section "${entry.heading}" not found in [[${baseTarget}]]`
          : `Transclusion target [[${baseTarget}]] not found`;
        return `\n<div class="transclusion-card" data-transclude-target="${escapeHtml(baseTarget)}"><div class="transclusion-header"><span>![[${escapeHtml(clean)}]]</span><span>Open Note &rarr;</span></div><div class="transclusion-body"><em>${escapeHtml(msg)}</em></div></div>\n`;
      }

      const headerTitle = `${entry.title || baseTarget}${entry.heading ? ` › #${entry.heading}` : ""}`;
      const renderedInner = renderMarkdownFragment(entry.content, workspaceSlug);
      return `\n<div class="transclusion-card" data-transclude-note-id="${escapeHtml(entry.noteId || "")}" data-transclude-target="${escapeHtml(baseTarget)}"><div class="transclusion-header"><span>${escapeHtml(headerTitle)}</span><span>Open &nearr;</span></div><div class="transclusion-body">${renderedInner}</div></div>\n`;
    },
  );

  // Transform [[WikiLink]] or [[WikiLink|Alias]]
  body = body.replace(
    /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
    (_m, target: string, alias?: string) => {
      const cleanTarget = target.trim();
      const label = (alias || cleanTarget).trim();
      return `<a href="#" class="wikilink-chip" data-wikilink="${escapeHtml(cleanTarget)}">${escapeHtml(label)}</a>`;
    },
  );

  // Restore code tokens before math + marked code rendering
  body = body.replace(/@@CMFRAG_(\d+)@@/g, (_m, i: string) => codeTokens[Number(i)] ?? "");
  body = renderMathExpressions(body);

  const renderer = new Renderer();
  renderer.code = ({ text, lang }) => {
    const cleanLang = (lang || "").trim().toLowerCase();
    if (cleanLang === "mermaid") {
      return `<div class="cortex-mermaid-wrap">${renderMermaidToSvg(text)}</div>`;
    }
    if (cleanLang === "cortex-query") {
      const trimmedQ = text.trim();
      const matched =
        queryResults?.[trimmedQ] ||
        Object.values(queryResults || {}).find((r) => r.query.trim() === trimmedQ);
      return renderQueryCardHtml(trimmedQ, matched);
    }
    return `<pre><code class="language-${escapeHtml(cleanLang || "text")}">${escapeHtml(text)}</code></pre>`;
  };

  const rawHtml = marked.parse(body, { gfm: true, breaks: true, renderer }) as string;
  return sanitizeHtmlOutput(rawHtml);
}

const SLASH_ITEMS = [
  { cmd: "/h1", label: "Heading 1", snippet: "# " },
  { cmd: "/h2", label: "Heading 2", snippet: "## " },
  { cmd: "/task", label: "Checklist Task", snippet: "- [ ] " },
  { cmd: "/code", label: "Code Block", snippet: "```ts\n\n```\n" },
  { cmd: "/callout", label: "Callout Quote", snippet: "> **Note:** " },
  {
    cmd: "/table",
    label: "Markdown Table",
    snippet: "| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n",
  },
  { cmd: "/link", label: "Internal WikiLink", snippet: "[[]]" },
];

export function MarkdownWorkspace({
  workspaceSlug,
  workspaceNotes,
  openTabs,
  activeNote,
  draftContent,
  dirty,
  saving,
  lastSavedAt,
  headings,
  backlinks,
  unlinkedMentions,
  relatedNotes,
  versions,
  localGraph,
  transclusions = {},
  queryResults = {},
  highlightLines,
  conflict,
  typography,
  writingPrompts,
  writingProfile,
  noteGDriveLink,
  providers = [],
  selectedProviderId,
  onSelectProviderId,
  localFileBanner,
  onClearHighlight,
  onSelectTab,
  onCloseTab,
  onChangeDraft,
  onSaveNow,
  onToggleFavorite,
  onTogglePin,
  onTrashNote,
  onRenameNote,
  onInlineRewrite,
  onRequestCritique,
  onUploadAttachment,
  onOpenNoteById,
  onOpenOrCreateWikiLink,
  onLinkMention,
  onRestoreVersion,
  onResolveConflict,
  onToggleCheckboxLine,
  onAskAiAboutNote,
  onOpenWritingStudio,
  onOpenDriveExport,
}: MarkdownWorkspaceProps) {
  const [viewMode, setViewMode] = useState<"zen" | "split" | "preview" | "graph">(
    "zen",
  );
  const [inspectorTab, setInspectorTab] = useState<
    "backlinks" | "mentions" | "related" | "outline" | "history" | null
  >(null);
  const [newTagInput, setNewTagInput] = useState("");
  const [wikiQuery, setWikiQuery] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<VersionItem | null>(null);

  // Zen Editor defaults: clean prose first, frontmatter folded & expandable
  const [frontmatterFolded, setFrontmatterFolded] = useState(true);
  const [activeCursorLine, setActiveCursorLine] = useState(1);
  const [cursorOffset, setCursorOffset] = useState(0);

  // In-Note Find & Replace State (Ctrl+F / Ctrl+H)
  const [findOpen, setFindOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findRegex, setFindRegex] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Compare with Another Note Modal State
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareFilter, setCompareFilter] = useState("");
  const [compareLoading, setCompareLoading] = useState(false);

  // Editorial Critique / Margin Comments State
  const [critiqueOpen, setCritiqueOpen] = useState(false);
  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueComments, setCritiqueComments] = useState<CritiqueCommentItem[]>([]);
  const [critiqueMeta, setCritiqueMeta] = useState<{
    providerUsed?: string;
    fallbackWarning?: string;
  } | null>(null);
  const [critiqueError, setCritiqueError] = useState("");

  // Minimalist Focus Sprint Timer State
  const [sprintPresetMin, setSprintPresetMin] = useState<15 | 25>(15);
  const [sprintRemainingSec, setSprintRemainingSec] = useState(15 * 60);
  const [sprintRunning, setSprintRunning] = useState(false);

  // Expandable Properties / Metadata Drawer
  const [propsExpanded, setPropsExpanded] = useState(false);
  const [newPropKey, setNewPropKey] = useState("");
  const [newPropVal, setNewPropVal] = useState("");
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Inline Rename / Move UI
  const [renamingOpen, setRenamingOpen] = useState(false);
  const [renamePathInput, setRenamePathInput] = useState("");
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [renameError, setRenameError] = useState("");

  // Floating Selection Toolbar State (Zen Editor signature interaction)
  const [selectionInfo, setSelectionInfo] = useState<{
    start: number;
    end: number;
    text: string;
  } | null>(null);
  const [floatingAiPrompt, setFloatingAiPrompt] = useState("");

  // Inline Tracked-Changes AI Diff Review State
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteRange, setRewriteRange] = useState<{
    start: number;
    end: number;
    selectedText: string;
    scope: "selection" | "document";
  } | null>(null);
  const [rewriteInstruction, setRewriteInstruction] = useState("Proofread and polish clarity");
  const [rewriteResult, setRewriteResult] = useState<InlineRewriteResult | null>(null);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [streamingPreview, setStreamingPreview] = useState("");
  const [rewriteError, setRewriteError] = useState("");

  // Hover WikiLink Preview Popover
  const [hoveredWikiPreview, setHoveredWikiPreview] = useState<{
    title: string;
    relPath: string;
    tags: string[];
    objectType: string;
    wordCount: number;
    x: number;
    y: number;
  } | null>(null);

  // Per-hunk 3-way conflict resolution choices
  const [hunkChoices, setHunkChoices] = useState<
    Record<number, "local" | "server" | "both">
  >({});

  // Live writing metrics + glossary terminology audit
  const writingMetrics = useMemo(
    () => computeWritingMetrics(draftContent, writingProfile?.glossary || []),
    [draftContent, writingProfile?.glossary],
  );

  const pinnedPrompts = useMemo(
    () => writingPrompts.filter((p) => p.isPinned).slice(0, 5),
    [writingPrompts],
  );

  const mergeHunks = useMemo(() => {
    if (!conflict) return [];
    const localBlocks = conflict.localContent.split(/\n{2,}/);
    const serverBlocks = conflict.serverContent.split(/\n{2,}/);
    const maxLen = Math.max(localBlocks.length, serverBlocks.length);
    const hunks: Array<{
      index: number;
      same: boolean;
      localText: string;
      serverText: string;
    }> = [];
    for (let i = 0; i < maxLen; i++) {
      const l = localBlocks[i] ?? "";
      const s = serverBlocks[i] ?? "";
      hunks.push({
        index: i,
        same: l === s,
        localText: l,
        serverText: s,
      });
    }
    return hunks;
  }, [conflict]);

  function buildHunkMergedText(): string {
    return mergeHunks
      .map((h) => {
        if (h.same) return h.localText;
        const pick = hunkChoices[h.index] || "both";
        if (pick === "local") return h.localText;
        if (pick === "server") return h.serverText;
        return [h.serverText, h.localText].filter(Boolean).join("\n\n");
      })
      .filter((s) => s.length > 0)
      .join("\n\n");
  }

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const fmSplit = useMemo(() => splitFrontmatterSection(draftContent), [draftContent]);
  const editorVisibleValue =
    frontmatterFolded && fmSplit ? fmSplit.bodyAfterFm : draftContent;
  const lineNumberOffset = frontmatterFolded && fmSplit ? fmSplit.fmLineCount : 0;

  const findMatches = useMemo(() => {
    if (!findOpen || !findQuery) return [];
    return findMatchesInText(editorVisibleValue, findQuery, {
      caseSensitive: findCaseSensitive,
      regex: findRegex,
    });
  }, [findOpen, findQuery, editorVisibleValue, findCaseSensitive, findRegex]);

  const safeActiveMatchIndex =
    findMatches.length > 0
      ? ((activeMatchIndex % findMatches.length) + findMatches.length) %
        findMatches.length
      : 0;

  const useLayeredBackdrop =
    viewMode === "zen" &&
    editorVisibleValue.length > 0 &&
    (typography.focusParagraph ||
      typography.liveSyntax ||
      (findOpen && findMatches.length > 0));

  const backdropHtml = useMemo(() => {
    if (!useLayeredBackdrop) return "";
    return buildEditorBackdropHtml({
      text: editorVisibleValue,
      cursorOffset,
      cursorLineIndex: Math.max(0, activeCursorLine - lineNumberOffset - 1),
      focusParagraph: typography.focusParagraph,
      liveSyntax: typography.liveSyntax,
      findMatches: findOpen ? findMatches : [],
      activeMatchIndex: safeActiveMatchIndex,
    });
  }, [
    useLayeredBackdrop,
    editorVisibleValue,
    cursorOffset,
    activeCursorLine,
    lineNumberOffset,
    typography.focusParagraph,
    typography.liveSyntax,
    findOpen,
    findMatches,
    safeActiveMatchIndex,
  ]);

  useEffect(() => {
    setRenamingOpen(false);
    setRenameError("");
    setRewriteOpen(false);
    setRewriteResult(null);
    setRewriteRange(null);
    setSelectionInfo(null);
    setAiMenuOpen(false);
    setMoreMenuOpen(false);
    setCompareModalOpen(false);
    setCursorOffset(0);
    setActiveCursorLine(1);
  }, [activeNote?.id]);

  // Focus editor cursor when citation highlight changes
  useEffect(() => {
    if (!highlightLines || !editorRef.current) return;
    if (frontmatterFolded && fmSplit && highlightLines.start <= fmSplit.fmLineCount) {
      setFrontmatterFolded(false);
    }
    const targetText = editorVisibleValue;
    const lines = targetText.split(/\r?\n/);
    const relLine = Math.max(1, highlightLines.start - lineNumberOffset);
    let offset = 0;
    for (let i = 0; i < Math.min(relLine - 1, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    const ta = editorRef.current;
    ta.focus();
    ta.setSelectionRange(offset, offset + (lines[relLine - 1]?.length || 0));
    const approxY = Math.max(0, (relLine - 4) * 21);
    ta.scrollTop = approxY;
    if (gutterRef.current) gutterRef.current.scrollTop = approxY;
    if (backdropRef.current) backdropRef.current.scrollTop = approxY;
    setActiveCursorLine(highlightLines.start);
    setCursorOffset(offset);
  }, [highlightLines, activeNote?.id]);

  function syncSelectionInfo(ta: HTMLTextAreaElement) {
    const baseOffset = frontmatterFolded && fmSplit ? fmSplit.rawFmWithNewline.length : 0;
    if (ta.selectionStart !== ta.selectionEnd) {
      const start = baseOffset + ta.selectionStart;
      const end = baseOffset + ta.selectionEnd;
      const text = draftContent.slice(start, end);
      if (text.trim().length > 0) {
        setSelectionInfo({ start, end, text });
        return;
      }
    }
    setSelectionInfo(null);
  }

  // Sprint timer countdown effect
  useEffect(() => {
    if (!sprintRunning) return;
    const id = window.setInterval(() => {
      setSprintRemainingSec((prev) => {
        if (prev <= 1) {
          setSprintRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sprintRunning]);

  async function runEditorialCritique() {
    if (!activeNote || !onRequestCritique) return;
    setAiMenuOpen(false);
    setCritiqueOpen(true);
    setCritiqueLoading(true);
    setCritiqueError("");
    try {
      const res = await onRequestCritique({
        markdown: draftContent,
        noteRelPath: activeNote.relPath,
        providerId: selectedProviderId,
      });
      setCritiqueComments(res.comments || []);
      setCritiqueMeta({
        providerUsed: res.providerUsed,
        fallbackWarning: res.fallbackWarning,
      });
    } catch (err) {
      setCritiqueError(err instanceof Error ? err.message : "Editorial critique failed");
    } finally {
      setCritiqueLoading(false);
    }
  }

  async function applyCritiqueFix(item: CritiqueCommentItem) {
    if (!activeNote) return;
    const idx = draftContent.indexOf(item.quote);
    const start = idx >= 0 ? idx : fmSplit ? fmSplit.rawFmWithNewline.length : 0;
    const end = idx >= 0 ? idx + item.quote.length : draftContent.length;
    const targetText = idx >= 0 ? item.quote : draftContent.slice(start, end);

    if (item.suggestion && idx >= 0) {
      // Open direct inline tracked-changes diff for the exact suggested fix
      setRewriteOpen(false);
      setRewriteError("");
      setRewriteInstruction(`Critique (${item.category}): ${item.comment}`);
      setRewriteRange({
        start,
        end,
        selectedText: targetText,
        scope: "selection",
      });
      setRewriteResult({
        replacementText: item.suggestion,
        diffPreview: "",
        diffLevel: "word",
        providerUsed: critiqueMeta?.providerUsed || "editorial-critique",
      });
      setCritiqueComments((prev) => prev.filter((c) => c.id !== item.id));
      return;
    }

    // No drop-in suggestion: run AI rewrite on the quoted passage using the critique feedback
    await triggerAiRewriteOnRange(
      {
        start,
        end,
        selectedText: targetText,
        scope: idx >= 0 ? "selection" : "document",
      },
      `Address editorial critique (${item.category}): ${item.comment}`,
    );
    setCritiqueComments((prev) => prev.filter((c) => c.id !== item.id));
  }

  async function triggerAiRewriteOnRange(
    range: { start: number; end: number; selectedText: string; scope: "selection" | "document" },
    instruction: string,
    targetLanguage?: string,
    diffLevel?: DiffGranularity,
  ) {
    if (!activeNote || !onInlineRewrite || !range.selectedText.trim()) return;
    setAiMenuOpen(false);
    setSelectionInfo(null);
    setRewriteOpen(false);
    setRewriteRange(range);
    setRewriteInstruction(instruction);
    setRewriteLoading(true);
    setStreamingPreview("");
    setRewriteError("");
    try {
      const result = await onInlineRewrite({
        selectedText: range.selectedText,
        instruction,
        noteRelPath: activeNote.relPath,
        scope: range.scope,
        targetLanguage,
        diffLevel: diffLevel || writingProfile?.defaultDiffLevel || "word",
        providerId: selectedProviderId,
        onStreamChunk: (partial) => setStreamingPreview(partial),
      });
      setRewriteResult(result);
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : "AI rewrite failed");
      setRewriteOpen(true);
    } finally {
      setRewriteLoading(false);
      setStreamingPreview("");
    }
  }

  async function triggerDocumentRewrite(instruction: string, targetLanguage?: string) {
    if (!activeNote) return;
    const bodyStart = fmSplit ? fmSplit.rawFmWithNewline.length : 0;
    const bodyText = draftContent.slice(bodyStart);
    if (!bodyText.trim()) return;
    await triggerAiRewriteOnRange(
      {
        start: bodyStart,
        end: draftContent.length,
        selectedText: bodyText,
        scope: "document",
      },
      instruction,
      targetLanguage,
    );
  }

  function openInlineRewriteFromCursor() {
    if (!activeNote) return;
    const ta = editorRef.current;
    const baseOffset = frontmatterFolded && fmSplit ? fmSplit.rawFmWithNewline.length : 0;

    let start = 0;
    let end = 0;
    let scope: "selection" | "document" = "selection";
    if (ta) {
      if (ta.selectionStart !== ta.selectionEnd) {
        start = baseOffset + ta.selectionStart;
        end = baseOffset + ta.selectionEnd;
      } else {
        const cursor = baseOffset + ta.selectionStart;
        const lineStart = draftContent.lastIndexOf("\n", Math.max(0, cursor - 1)) + 1;
        const nlAfter = draftContent.indexOf("\n", cursor);
        const lineEnd = nlAfter === -1 ? draftContent.length : nlAfter;
        start = lineStart;
        end = lineEnd;
      }
    } else {
      start = fmSplit ? fmSplit.rawFmWithNewline.length : 0;
      end = draftContent.length;
      scope = "document";
    }

    const snippet = draftContent.slice(start, end);
    if (!snippet.trim()) {
      const bodyStart = fmSplit ? fmSplit.rawFmWithNewline.length : 0;
      const bodyText = draftContent.slice(bodyStart);
      setRewriteError("");
      setRewriteResult(null);
      setRewriteRange({
        start: bodyStart,
        end: draftContent.length,
        selectedText: bodyText,
        scope: "document",
      });
      setRewriteOpen(true);
      return;
    }

    setRewriteError("");
    setRewriteResult(null);
    setRewriteRange({ start, end, selectedText: snippet, scope });
    setRewriteOpen(true);
  }

  function openFindBar(withReplace = false) {
    if (!activeNote) return;
    if (viewMode === "preview" || viewMode === "graph") {
      setViewMode("zen");
    }
    const ta = editorRef.current;
    if (ta && ta.selectionStart !== ta.selectionEnd) {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (sel.length > 0 && !sel.includes("\n") && sel.length <= 120) {
        setFindQuery(sel);
        setActiveMatchIndex(0);
      }
    }
    setFindOpen(true);
    if (withReplace) setReplaceOpen(true);
    setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 0);
  }

  function jumpToMatch(index: number) {
    if (findMatches.length === 0) return;
    const wrapped = ((index % findMatches.length) + findMatches.length) % findMatches.length;
    setActiveMatchIndex(wrapped);
    const m = findMatches[wrapped];
    const ta = editorRef.current;
    if (!ta || !m) return;
    const relLine = editorVisibleValue.slice(0, m.start).split(/\r?\n/).length;
    const lhPx = Math.round(typography.fontSize * typography.lineHeight * 100) / 100;
    const targetTop = Math.max(0, (relLine - 5) * lhPx);
    ta.scrollTop = targetTop;
    if (backdropRef.current) backdropRef.current.scrollTop = targetTop;
    if (gutterRef.current) gutterRef.current.scrollTop = targetTop;
    setCursorOffset(m.start);
    setActiveCursorLine(lineNumberOffset + relLine);
  }

  function replaceCurrentMatch() {
    if (findMatches.length === 0) return;
    const m = findMatches[safeActiveMatchIndex];
    if (!m) return;
    const nextVisible =
      editorVisibleValue.slice(0, m.start) + replaceQuery + editorVisibleValue.slice(m.end);
    handleVisibleEditorChange(nextVisible);
  }

  function replaceAllMatches() {
    if (findMatches.length === 0) return;
    let nextVisible = "";
    let lastPos = 0;
    for (const m of findMatches) {
      nextVisible += editorVisibleValue.slice(lastPos, m.start) + replaceQuery;
      lastPos = m.end;
    }
    nextVisible += editorVisibleValue.slice(lastPos);
    handleVisibleEditorChange(nextVisible);
    setActiveMatchIndex(0);
  }

  function openVersionDiff(v: VersionItem) {
    setSelectedVersion(null);
    setRewriteOpen(false);
    setRewriteError("");
    setRewriteInstruction(
      `Snapshot diff: ${v.summary} (${new Date(v.created_at).toLocaleString()})`,
    );
    setRewriteRange({
      start: 0,
      end: draftContent.length,
      selectedText: draftContent,
      scope: "document",
    });
    setRewriteResult({
      replacementText: v.content,
      diffPreview: "",
      diffLevel: writingProfile?.defaultDiffLevel || "word",
      providerUsed: "snapshot-diff",
    });
  }

  async function openCompareWithNote(target: NoteSummary) {
    setCompareLoading(true);
    try {
      const res = await fetch(
        `/api/notes?workspaceSlug=${encodeURIComponent(workspaceSlug)}&noteId=${encodeURIComponent(target.id)}`,
      );
      if (!res.ok) return;
      const data = await res.json();
      const otherBody = (data.note?.body as string) ?? "";
      setCompareModalOpen(false);
      setRewriteOpen(false);
      setRewriteError("");
      setRewriteInstruction(`Compare with [[${target.title}]] (${target.relPath})`);
      setRewriteRange({
        start: 0,
        end: draftContent.length,
        selectedText: draftContent,
        scope: "document",
      });
      setRewriteResult({
        replacementText: otherBody,
        diffPreview: "",
        diffLevel: writingProfile?.defaultDiffLevel || "word",
        providerUsed: "note-compare",
      });
    } finally {
      setCompareLoading(false);
    }
  }

  // Ctrl+S, Ctrl+I, Ctrl+F, Ctrl+H shortcuts inside workspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (activeNote) onSaveNow();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
        if (activeNote && (viewMode === "zen" || viewMode === "split")) {
          e.preventDefault();
          openInlineRewriteFromCursor();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (activeNote) {
          e.preventDefault();
          openFindBar(false);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "h") {
        if (activeNote) {
          e.preventDefault();
          openFindBar(true);
        }
      } else if (e.key === "Escape" && findOpen) {
        e.preventDefault();
        setFindOpen(false);
        editorRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const parsedTags = useMemo(() => {
    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(draftContent);
    if (!fmMatch) return activeNote?.tags || [];
    const inline = /^tags:\s*\[([^\]]*)\]/m.exec(fmMatch[1]);
    if (inline) {
      return inline[1]
        .split(",")
        .map((s) => s.replace(/["'#]/g, "").trim().toLowerCase())
        .filter(Boolean);
    }
    return activeNote?.tags || [];
  }, [draftContent, activeNote?.tags]);

  const parsedProperties = useMemo(
    () => parseFrontmatterEntries(draftContent),
    [draftContent],
  );

  const previewHtml = useMemo(
    () => renderMarkdownFragment(draftContent, workspaceSlug, transclusions, queryResults),
    [draftContent, workspaceSlug, transclusions, queryResults],
  );

  // Bind click events on rendered [[WikiLink]] chips, transclusion headers, query links & task checkboxes inside preview
  useEffect(() => {
    const container = previewRef.current;
    if (!container) return;

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const chip = target.closest("a.wikilink-chip") as HTMLElement | null;
      if (chip) {
        e.preventDefault();
        const wl = chip.getAttribute("data-wikilink");
        if (wl) onOpenOrCreateWikiLink(wl);
        return;
      }

      const queryLink = target.closest("[data-query-note-id]") as HTMLElement | null;
      if (queryLink) {
        e.preventDefault();
        const nid = queryLink.getAttribute("data-query-note-id");
        const lnRaw = queryLink.getAttribute("data-query-line");
        if (nid) onOpenNoteById(nid, lnRaw ? Number(lnRaw) : undefined);
        return;
      }

      const transcludeHdr = target.closest(".transclusion-header") as HTMLElement | null;
      if (transcludeHdr) {
        const card = transcludeHdr.closest(".transclusion-card") as HTMLElement | null;
        const noteId = card?.getAttribute("data-transclude-note-id");
        const fallbackTarget = card?.getAttribute("data-transclude-target");
        if (noteId) {
          onOpenNoteById(noteId);
        } else if (fallbackTarget) {
          onOpenOrCreateWikiLink(fallbackTarget);
        }
        return;
      }

      if (target instanceof HTMLInputElement && target.type === "checkbox") {
        const checkboxes = Array.from(
          container.querySelectorAll('input[type="checkbox"]'),
        );
        const cbIndex = checkboxes.indexOf(target);
        if (cbIndex >= 0) {
          const lines = draftContent.split(/\r?\n/);
          let found = 0;
          for (let i = 0; i < lines.length; i++) {
            if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) {
              if (found === cbIndex) {
                onToggleCheckboxLine(i + 1);
                break;
              }
              found++;
            }
          }
        }
      }
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const chip = target.closest("a.wikilink-chip") as HTMLElement | null;
      if (!chip) return;
      const wl = chip.getAttribute("data-wikilink");
      if (!wl) return;
      const norm = wl.replace(/\.md$/i, "").trim().toLowerCase();
      const match = workspaceNotes.find(
        (n) =>
          n.title.toLowerCase() === norm ||
          n.relPath.replace(/\.md$/i, "").toLowerCase() === norm ||
          n.relPath.split("/").pop()?.replace(/\.md$/i, "").toLowerCase() === norm,
      );
      if (!match) return;
      const rect = chip.getBoundingClientRect();
      setHoveredWikiPreview({
        title: match.title,
        relPath: match.relPath,
        tags: match.tags,
        objectType: match.objectType,
        wordCount: match.wordCount,
        x: Math.min(rect.left, window.innerWidth - 290),
        y: rect.bottom + 6,
      });
    };

    const handleMouseOut = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("a.wikilink-chip")) {
        setHoveredWikiPreview(null);
      }
    };

    container.addEventListener("click", handleClick);
    container.addEventListener("mouseover", handleMouseOver);
    container.addEventListener("mouseout", handleMouseOut);
    return () => {
      container.removeEventListener("click", handleClick);
      container.removeEventListener("mouseover", handleMouseOver);
      container.removeEventListener("mouseout", handleMouseOut);
    };
  }, [previewHtml, draftContent, workspaceNotes, onOpenNoteById, onOpenOrCreateWikiLink, onToggleCheckboxLine]);

  function syncCursorLine(ta: HTMLTextAreaElement) {
    const pos = ta.selectionStart;
    const relLine = ta.value.slice(0, pos).split(/\r?\n/).length;
    setCursorOffset(pos);
    setActiveCursorLine(lineNumberOffset + relLine);
    if (typography.typewriterMode && viewMode === "zen") {
      const lhPx = Math.round(typography.fontSize * typography.lineHeight * 100) / 100;
      const desiredTop = Math.max(0, (relLine - 1) * lhPx);
      if (Math.abs(ta.scrollTop - desiredTop) > lhPx * 0.6) {
        ta.scrollTop = desiredTop;
        if (backdropRef.current) backdropRef.current.scrollTop = desiredTop;
        if (gutterRef.current) gutterRef.current.scrollTop = desiredTop;
      }
    }
  }

  function handleVisibleEditorChange(visibleNext: string) {
    const fullNext =
      frontmatterFolded && fmSplit ? fmSplit.rawFmWithNewline + visibleNext : visibleNext;
    handleEditorChange(fullNext);
  }

  function handleEditorChange(val: string) {
    onChangeDraft(val);
    const ta = editorRef.current;
    if (!ta) return;
    syncCursorLine(ta);
    const pos = ta.selectionStart;
    const beforeCursor = ta.value.slice(0, pos);

    const wikiMatch = /\[\[([^\]\n]*)$/.exec(beforeCursor);
    if (wikiMatch) {
      setWikiQuery(wikiMatch[1]);
      setSlashQuery(null);
      return;
    }
    setWikiQuery(null);

    const slashMatch = /(?:^|\n)(\/[a-z0-9]*)$/.exec(beforeCursor);
    if (slashMatch) {
      setSlashQuery(slashMatch[1]);
      return;
    }
    setSlashQuery(null);
  }

  function insertAtCursor(before: string, after = "") {
    const ta = editorRef.current;
    const baseText = editorVisibleValue;
    if (!ta) {
      handleVisibleEditorChange(`${baseText}${before}${after}`);
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = baseText.slice(start, end);
    const next =
      baseText.slice(0, start) +
      before +
      selected +
      after +
      baseText.slice(end);
    handleVisibleEditorChange(next);
    setTimeout(() => {
      ta.focus();
      const cursor = start + before.length + selected.length;
      ta.setSelectionRange(cursor, cursor);
      syncCursorLine(ta);
    }, 0);
  }

  function applyWikiSuggestion(title: string) {
    const ta = editorRef.current;
    if (!ta) return;
    const pos = ta.selectionStart;
    const before = ta.value.slice(0, pos).replace(/\[\[([^\]\n]*)$/, `[[${title}]]`);
    const after = ta.value.slice(pos);
    handleVisibleEditorChange(before + after);
    setWikiQuery(null);
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(before.length, before.length);
      syncCursorLine(ta);
    }, 0);
  }

  function applySlashCommand(snippet: string) {
    const ta = editorRef.current;
    if (!ta) return;
    const pos = ta.selectionStart;
    const before = ta.value.slice(0, pos).replace(/\/[a-z0-9]*$/, snippet);
    const after = ta.value.slice(pos);
    handleVisibleEditorChange(before + after);
    setSlashQuery(null);
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(before.length, before.length);
      syncCursorLine(ta);
    }, 0);
  }

  function handleEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const val = ta.value;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;

      if (start === end && !e.shiftKey) {
        const next = val.slice(0, start) + "  " + val.slice(end);
        handleVisibleEditorChange(next);
        setTimeout(() => {
          ta.setSelectionRange(start + 2, start + 2);
          syncCursorLine(ta);
        }, 0);
        return;
      }

      const lineStart = val.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const nlAfterEnd = val.indexOf("\n", end);
      const lineEnd = nlAfterEnd === -1 ? val.length : nlAfterEnd;
      const block = val.slice(lineStart, lineEnd);
      const lines = block.split("\n");
      let deltaFirst = 0;
      let deltaTotal = 0;

      const updated = lines.map((line, idx) => {
        if (e.shiftKey) {
          if (line.startsWith("  ")) {
            if (idx === 0) deltaFirst -= 2;
            deltaTotal -= 2;
            return line.slice(2);
          }
          if (line.startsWith("\t") || line.startsWith(" ")) {
            if (idx === 0) deltaFirst -= 1;
            deltaTotal -= 1;
            return line.slice(1);
          }
          return line;
        }
        if (idx === 0) deltaFirst += 2;
        deltaTotal += 2;
        return `  ${line}`;
      });

      const next = val.slice(0, lineStart) + updated.join("\n") + val.slice(lineEnd);
      handleVisibleEditorChange(next);
      setTimeout(() => {
        ta.setSelectionRange(
          Math.max(lineStart, start + deltaFirst),
          Math.max(lineStart, end + deltaTotal),
        );
        syncCursorLine(ta);
      }, 0);
    }
  }

  async function runInlineRewrite(
    customInstruction?: string,
    targetLanguage?: string,
    diffLevel?: DiffGranularity,
  ) {
    if (!activeNote || !rewriteRange || !onInlineRewrite) return;
    if (!rewriteRange.selectedText.trim()) return;
    const instruction = (customInstruction ?? rewriteInstruction).trim() || "Polish clarity";
    setRewriteInstruction(instruction);
    setRewriteLoading(true);
    setStreamingPreview("");
    setRewriteError("");
    try {
      const result = await onInlineRewrite({
        selectedText: rewriteRange.selectedText,
        instruction,
        noteRelPath: activeNote.relPath,
        scope: rewriteRange.scope,
        targetLanguage,
        diffLevel: diffLevel || writingProfile?.defaultDiffLevel || "word",
        providerId: selectedProviderId,
        onStreamChunk: (partial) => setStreamingPreview(partial),
      });
      setRewriteResult(result);
      setRewriteOpen(false);
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : "Inline rewrite failed");
    } finally {
      setRewriteLoading(false);
      setStreamingPreview("");
    }
  }

  function applyResolvedRewrite(resolvedText: string) {
    if (!rewriteRange) return;
    const nextFull =
      draftContent.slice(0, rewriteRange.start) +
      resolvedText +
      draftContent.slice(rewriteRange.end);
    onChangeDraft(nextFull);
    setRewriteOpen(false);
    setRewriteResult(null);
    setRewriteRange(null);
  }

  function discardRewrite() {
    setRewriteOpen(false);
    setRewriteResult(null);
    setRewriteRange(null);
    setRewriteError("");
  }

  const wikiSuggestions = useMemo(() => {
    if (wikiQuery === null) return [];
    const q = wikiQuery.toLowerCase();
    return workspaceNotes
      .filter(
        (n) =>
          n.id !== activeNote?.id &&
          (n.title.toLowerCase().includes(q) || n.relPath.toLowerCase().includes(q)),
      )
      .slice(0, 7);
  }, [wikiQuery, workspaceNotes, activeNote?.id]);

  const slashSuggestions = useMemo(() => {
    if (slashQuery === null) return [];
    const q = slashQuery.toLowerCase();
    return SLASH_ITEMS.filter(
      (item) => item.cmd.includes(q) || item.label.toLowerCase().includes(q.slice(1)),
    );
  }, [slashQuery]);

  if (!activeNote) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#09090b]">
        <div className="max-w-md space-y-3">
          <Network className="w-10 h-10 text-emerald-500/70 mx-auto" />
          <h2 className="text-lg font-semibold text-zinc-100">
            Select or create a Markdown note
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Every note is saved directly as a standard <code className="text-emerald-300">.md</code>{" "}
            file inside your Proxmox vault directory with real-time FTS5, semantic embeddings, and backlink indexing.
          </p>
        </div>
      </div>
    );
  }

  const highlightedBlock =
    highlightLines &&
    draftContent
      .split(/\r?\n/)
      .slice(Math.max(0, highlightLines.start - 1), highlightLines.end)
      .join("\n");

  const activeFont = getZenFontOption(typography.fontFamily);
  const editorFontClass = activeFont.className;

  const editorMeasureStyle =
    typography.measure === "narrow"
      ? "60ch"
      : typography.measure === "medium"
        ? "72ch"
        : typography.measure === "wide"
          ? "88ch"
          : "100%";

  const lineHeightPx = Math.round(typography.fontSize * typography.lineHeight * 100) / 100;
  const activeDiffReview = Boolean(rewriteRange && rewriteResult);

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0b0b0e]">
      {/* Compact Document Tabs Bar (only shown when > 1 tab open for minimalist Zen calm) */}
      {openTabs.length > 1 && (
        <div className="flex items-center gap-1 px-3 pt-1.5 bg-[#09090b] border-b border-zinc-800/70 overflow-x-auto shrink-0">
          {openTabs.map((tab) => {
            const isCurrent = tab.id === activeNote.id;
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                className={`group flex items-center gap-2 px-3 py-1 rounded-t-lg text-xs border-x border-t cursor-pointer shrink-0 max-w-[190px] transition ${
                  isCurrent
                    ? "bg-[#0b0b0e] border-zinc-800 text-zinc-100 font-medium"
                    : "bg-transparent border-transparent text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <span className="truncate">{tab.title}</span>
                {isCurrent && dirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }}
                  className="opacity-50 hover:opacity-100 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Minimalist Zen Document Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 border-b border-zinc-800/60 bg-[#0b0b0e] shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-xs flex-wrap">
          {renamingOpen ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onRenameNote || !renamePathInput.trim()) return;
                setRenamingBusy(true);
                setRenameError("");
                try {
                  await onRenameNote(renamePathInput.trim());
                  setRenamingOpen(false);
                } catch (err) {
                  setRenameError(err instanceof Error ? err.message : "Rename failed");
                } finally {
                  setRenamingBusy(false);
                }
              }}
              className="flex items-center gap-1.5 flex-wrap"
            >
              <input
                value={renamePathInput}
                onChange={(e) => setRenamePathInput(e.target.value)}
                placeholder="folder/note-name.md"
                autoFocus
                className="w-56 bg-zinc-950 border border-emerald-500/60 rounded-md px-2 py-0.5 font-mono text-xs text-zinc-100 focus:outline-none"
              />
              <button
                type="submit"
                disabled={renamingBusy}
                className="px-2 py-0.5 rounded bg-emerald-600 text-zinc-950 font-semibold text-[11px] hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
              >
                {renamingBusy ? "Renaming..." : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRenamingOpen(false);
                  setRenameError("");
                }}
                className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 text-[11px] hover:bg-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              {renameError && (
                <span className="text-[11px] text-rose-400">{renameError}</span>
              )}
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!onRenameNote) return;
                  setRenamePathInput(activeNote.relPath);
                  setRenameError("");
                  setRenamingOpen(true);
                }}
                title={`${workspaceSlug}/${activeNote.relPath} — click to rename`}
                className="group inline-flex items-center gap-1.5 text-zinc-200 hover:text-white font-medium truncate max-w-[260px] cursor-pointer"
              >
                <span className="truncate">{activeNote.title}</span>
                {onRenameNote && (
                  <Pencil className="w-3 h-3 text-zinc-600 opacity-0 group-hover:opacity-100 transition shrink-0" />
                )}
              </button>

              <span className="text-[11px] text-zinc-500">
                {saving
                  ? "Saving…"
                  : dirty
                    ? "Unsaved"
                    : lastSavedAt
                      ? "Saved"
                      : "Synced"}
              </span>

              {noteGDriveLink && (
                <button
                  type="button"
                  onClick={() => onOpenDriveExport("gdrive")}
                  title={`Linked to Google Doc: ${noteGDriveLink.gdriveName}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-[10px] hover:bg-emerald-500/15 cursor-pointer"
                >
                  <Cloud className="w-3 h-3" />
                  <span className="hidden sm:inline">Docs Synced</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap relative">
          {/* Calm View Mode Switcher */}
          <div className="inline-flex rounded-lg border border-zinc-800/90 bg-zinc-950 p-0.5 text-[11px]">
            {(
              [
                { id: "zen", label: "Write", icon: Feather },
                { id: "split", label: "Split", icon: Columns2 },
                { id: "preview", label: "Read", icon: Eye },
                { id: "graph", label: "Graph", icon: Network },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`framer-press inline-flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
                    viewMode === m.id
                      ? "bg-zinc-800 text-zinc-100 font-medium"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{m.label}</span>
                </button>
              );
            })}
          </div>

          {/* Zen AI Edit Dropdown (Proofread / Tighten / Translate / Custom Prompts) */}
          <div className="relative">
            <button
              type="button"
              disabled={rewriteLoading}
              onClick={() => {
                setAiMenuOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
              className="framer-press inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer disabled:opacity-50"
              title="Run AI writing pass with inline tracked-changes diff (Ctrl+I)"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>{rewriteLoading ? "Editing…" : "AI Edit"}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {aiMenuOpen && (
              <div className="absolute right-0 mt-1.5 z-40 w-76 rounded-xl border border-zinc-800 bg-[#111114] shadow-2xl p-1.5 text-xs space-y-1">
                {providers.length > 0 && onSelectProviderId && (
                  <div className="px-2 py-1.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 shrink-0">
                      <Cpu className="w-3 h-3" /> Engine
                    </span>
                    <select
                      aria-label="AI Writing Engine"
                      value={selectedProviderId || "local-hybrid"}
                      onChange={(e) => onSelectProviderId(e.target.value as ProviderId)}
                      className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-md px-2 py-0.5 text-[11px] text-zinc-200 focus:outline-none focus:border-zinc-500"
                    >
                      {providers.map((prov) => (
                        <option key={prov.id} value={prov.id}>
                          {prov.name}
                          {!prov.available && prov.id !== "local-hybrid" ? " (offline)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {onRequestCritique && (
                  <button
                    type="button"
                    disabled={critiqueLoading}
                    onClick={runEditorialCritique}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/80 text-zinc-100 flex items-center justify-between gap-2 cursor-pointer border-b border-zinc-800/60 pb-2 mb-0.5"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <MessageSquareQuote className="w-3.5 h-3.5 text-zinc-400" />
                      {critiqueLoading ? "Reviewing…" : "Critique / Margin Comments"}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">REVIEW</span>
                  </button>
                )}

                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Run on Document (Tracked Diff)
                </div>
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {writingPrompts.slice(0, 12).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        triggerDocumentRewrite(p.instruction, p.targetLanguage || undefined)
                      }
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/80 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-zinc-200 font-medium truncate">{p.name}</span>
                      <span className="text-[10px] text-zinc-500 uppercase shrink-0">
                        {p.category}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="border-t border-zinc-800 pt-1 mt-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAiMenuOpen(false);
                      openInlineRewriteFromCursor();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/80 text-emerald-300 flex items-center justify-between cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      Custom AI Instruction…
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">Ctrl+I</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiMenuOpen(false);
                      onOpenWritingStudio();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/80 text-zinc-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-zinc-400" />
                    Customize Prompts &amp; Style Memory…
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiMenuOpen(false);
                      onAskAiAboutNote();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800/80 text-zinc-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                    Chat with AI about this note
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Export / Google Drive Sync */}
          <button
            type="button"
            onClick={() => onOpenDriveExport("export")}
            title="Export (DOCX, PDF, HTML) or Sync with Google Docs"
            className="framer-press inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Export / Docs</span>
          </button>

          {dirty && (
            <button
              type="button"
              onClick={() => onSaveNow()}
              title="Save (Ctrl+S)"
              className="framer-press inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-zinc-950 hover:bg-emerald-500 transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save
            </button>
          )}

          {/* Secondary Document Actions Overflow Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setAiMenuOpen(false);
              }}
              title="Document properties, formatting & actions"
              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 mt-1.5 z-40 w-56 rounded-xl border border-zinc-800 bg-[#111114] shadow-2xl p-1.5 text-xs space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openFindBar(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-zinc-400" />
                    Find &amp; Replace
                  </span>
                  <kbd className="text-[10px] font-mono text-zinc-500">Ctrl+F</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setCompareFilter("");
                    setCompareModalOpen(true);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <GitCompareArrows className="w-3.5 h-3.5 text-zinc-400" />
                  Compare with Note…
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPropsExpanded((v) => !v);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
                    Tags &amp; Properties
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {parsedTags.length + parsedProperties.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fileInputRef.current?.click();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5 text-zinc-400" />
                  Attach Image / File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(activeNote.relPath).catch(() => {});
                    setCopiedPath(true);
                    setTimeout(() => setCopiedPath(false), 1200);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  {copiedPath ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-zinc-400" />
                  )}
                  Copy File Path
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleFavorite();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      activeNote.isFavorite ? "text-amber-400" : "text-zinc-400"
                    }`}
                  />
                  {activeNote.isFavorite ? "Remove Star" : "Star Document"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePin();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                >
                  <Pin
                    className={`w-3.5 h-3.5 ${
                      activeNote.isPinned ? "text-emerald-400" : "text-zinc-400"
                    }`}
                  />
                  {activeNote.isPinned ? "Unpin Document" : "Pin to Top"}
                </button>
                <div className="border-t border-zinc-800 my-1" />
                <button
                  type="button"
                  onClick={() => {
                    onTrashNote();
                    setMoreMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Move to Trash
                </button>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const embed = await onUploadAttachment(f);
              if (embed) insertAtCursor(`\n${embed}\n`);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Expandable Tags, Formatting & YAML Properties Drawer (Hidden by default for Zen calm) */}
      {propsExpanded && (
        <div className="px-5 py-3 border-b border-zinc-800/70 bg-[#0d0d11] text-xs space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] font-medium text-zinc-300">
                type: {activeNote.objectType}
              </span>
              {parsedTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px]"
                >
                  <Tag className="w-2.5 h-2.5" />
                  {tag}
                  <button
                    type="button"
                    onClick={() =>
                      onChangeDraft(upsertTagInMarkdown(draftContent, undefined, tag))
                    }
                    className="hover:text-white cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTagInput.trim()) return;
                  onChangeDraft(upsertTagInMarkdown(draftContent, newTagInput));
                  setNewTagInput("");
                }}
                className="inline-flex items-center"
              >
                <input
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  placeholder="+ tag"
                  className="w-20 focus:w-28 transition-all bg-zinc-950 border border-zinc-800 rounded-md px-2 py-0.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </form>
            </div>

            <div className="flex items-center gap-1 text-zinc-400">
              <button
                type="button"
                title="Heading 1"
                onClick={() => insertAtCursor("# ")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Heading1 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Heading 2"
                onClick={() => insertAtCursor("## ")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Bold"
                onClick={() => insertAtCursor("**", "**")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Italic"
                onClick={() => insertAtCursor("*", "*")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Code block"
                onClick={() => insertAtCursor("```\n", "\n```")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Code className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Task checkbox"
                onClick={() => insertAtCursor("- [ ] ")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Insert WikiLink"
                onClick={() => insertAtCursor("[[", "]]")}
                className="p-1 rounded hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {parsedProperties.map((prop) => {
              const kLower = prop.key.toLowerCase();
              return (
                <div
                  key={prop.key}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 py-1"
                >
                  <span className="font-mono text-[11px] text-zinc-400 w-20 truncate shrink-0">
                    {prop.key}
                  </span>
                  {kLower === "type" ? (
                    <select
                      value={prop.value}
                      onChange={(e) =>
                        onChangeDraft(
                          upsertFrontmatterProperty(draftContent, prop.key, e.target.value),
                        )
                      }
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[11px] text-zinc-100 focus:outline-none"
                    >
                      {[
                        "note",
                        "essay",
                        "memo",
                        "prd",
                        "article",
                        "email",
                        "daily",
                        "project",
                        "meeting",
                        "literature",
                      ].map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      {![
                        "note",
                        "essay",
                        "memo",
                        "prd",
                        "article",
                        "email",
                        "daily",
                        "project",
                        "meeting",
                        "literature",
                      ].includes(prop.value) && (
                        <option value={prop.value}>{prop.value}</option>
                      )}
                    </select>
                  ) : kLower === "status" ? (
                    <select
                      value={prop.value}
                      onChange={(e) =>
                        onChangeDraft(
                          upsertFrontmatterProperty(draftContent, prop.key, e.target.value),
                        )
                      }
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[11px] text-zinc-100 focus:outline-none"
                    >
                      {["draft", "active", "review", "blocked", "done", "archived"].map(
                        (opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ),
                      )}
                    </select>
                  ) : kLower === "date" || kLower === "due" ? (
                    <input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}/.test(prop.value) ? prop.value.slice(0, 10) : ""}
                      onChange={(e) =>
                        onChangeDraft(
                          upsertFrontmatterProperty(draftContent, prop.key, e.target.value),
                        )
                      }
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[11px] text-zinc-100 focus:outline-none"
                    />
                  ) : (
                    <input
                      value={prop.value}
                      onChange={(e) =>
                        onChangeDraft(
                          upsertFrontmatterProperty(draftContent, prop.key, e.target.value),
                        )
                      }
                      placeholder={kLower === "url" ? "https://..." : "value"}
                      className="flex-1 bg-transparent text-[11px] text-zinc-100 focus:outline-none"
                    />
                  )}
                  <button
                    type="button"
                    title={`Remove ${prop.key}`}
                    onClick={() =>
                      onChangeDraft(upsertFrontmatterProperty(draftContent, prop.key, null))
                    }
                    className="text-zinc-500 hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newPropKey.trim()) return;
              onChangeDraft(
                upsertFrontmatterProperty(draftContent, newPropKey.trim(), newPropVal.trim()),
              );
              setNewPropKey("");
              setNewPropVal("");
            }}
            className="flex flex-wrap items-center gap-1.5"
          >
            <input
              value={newPropKey}
              onChange={(e) => setNewPropKey(e.target.value)}
              placeholder="property (e.g. status, due, url)"
              className="w-44 bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
            />
            <input
              value={newPropVal}
              onChange={(e) => setNewPropVal(e.target.value)}
              placeholder="value"
              className="w-44 bg-zinc-950 border border-zinc-800 rounded-md px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 font-medium cursor-pointer"
            >
              + Add Property
            </button>
            <button
              type="button"
              onClick={() => setPropsExpanded(false)}
              className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              Hide
            </button>
          </form>
        </div>
      )}

      {/* Highlighted AI Citation Callout */}
      {highlightLines && (
        <div className="mx-4 mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs shrink-0">
          <div className="flex items-center justify-between text-emerald-300 font-medium mb-1">
            <span>
              AI Source Citation Highlight: L{highlightLines.start}–L{highlightLines.end}
            </span>
            <button
              type="button"
              onClick={onClearHighlight}
              className="text-emerald-300/80 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {highlightedBlock && (
            <pre className="text-[11px] font-mono text-zinc-200 whitespace-pre-wrap max-h-24 overflow-y-auto bg-zinc-950/60 p-2 rounded">
              {highlightedBlock}
            </pre>
          )}
        </div>
      )}

      {/* Standalone Local Markdown File Banner (Electron Desktop) */}
      {localFileBanner && (
        <div className="px-4 sm:px-6 py-1.5 border-b border-zinc-800/70 bg-zinc-950/80 flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-zinc-300">
            <HardDrive className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
              Local File
            </span>
            <span className="font-mono text-[11px] text-zinc-400 truncate">
              {localFileBanner.filePath}
            </span>
          </div>
          <button
            type="button"
            onClick={localFileBanner.onClose}
            className="text-[11px] text-zinc-400 hover:text-zinc-100 px-2 py-0.5 rounded hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            Return to Vault
          </button>
        </div>
      )}

      {/* Minimalist 2px Writing Target Progress Hairline */}
      {typography.wordGoal > 0 && (
        <div
          className="h-[2px] w-full zen-hairline-track overflow-hidden shrink-0"
          title={`Writing Target: ${writingMetrics.wordCount} / ${typography.wordGoal} words (${Math.min(
            100,
            Math.round((writingMetrics.wordCount / typography.wordGoal) * 100),
          )}%)`}
        >
          <div
            className="h-full zen-hairline-fill transition-all duration-300"
            style={{
              width: `${Math.min(100, (writingMetrics.wordCount / typography.wordGoal) * 100)}%`,
            }}
          />
        </div>
      )}

      {/* Main Editor / Inline Diff Review / Preview / Local Graph Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Live Streaming Rewrite Progress Banner */}
        {rewriteLoading && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 max-w-md w-[90%] zen-floating-bar rounded-xl px-3.5 py-2 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2 text-zinc-200">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                Streaming editorial edit…
              </span>
              <span className="text-[10px] font-mono text-zinc-500">
                {streamingPreview.length > 0 ? `${streamingPreview.length} chars` : selectedProviderId || "local-hybrid"}
              </span>
            </div>
            {streamingPreview && (
              <div className="text-[11px] text-zinc-400 font-mono truncate">
                {streamingPreview.slice(-96)}
              </div>
            )}
          </div>
        )}

        {activeDiffReview && rewriteRange && rewriteResult ? (
          <InlineDiffReview
            originalText={rewriteRange.selectedText}
            revisedText={rewriteResult.replacementText}
            instruction={rewriteInstruction}
            initialGranularity={
              rewriteResult.diffLevel || writingProfile?.defaultDiffLevel || "word"
            }
            typography={typography}
            scope={rewriteRange.scope}
            fallbackWarning={rewriteResult.fallbackWarning}
            providerUsed={rewriteResult.providerUsed}
            busy={rewriteLoading}
            onApply={applyResolvedRewrite}
            onDiscard={discardRewrite}
            onRetry={async (nextInstruction, nextGranularity) => {
              await runInlineRewrite(nextInstruction, undefined, nextGranularity);
            }}
          />
        ) : viewMode === "graph" ? (
          <div className="flex-1 min-h-0">
            <KnowledgeGraph
              graph={localGraph}
              activeNoteId={activeNote.id}
              onSelectNote={(id) => onOpenNoteById(id)}
              compact
            />
          </div>
        ) : (
          <>
            {(viewMode === "zen" || viewMode === "split") && (
              <div
                className={`relative flex flex-col min-w-0 min-h-0 bg-[#0b0b0e] ${
                  viewMode === "split" ? "w-1/2 border-r border-zinc-800/70" : "flex-1"
                }`}
              >
                {/* Floating Selection Toolbar — appears smoothly when text is highlighted */}
                {selectionInfo && (
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-[94%] zen-floating-bar rounded-xl px-2 py-1.5 flex flex-wrap items-center gap-1 text-[11px] apple-spring">
                    <div className="flex items-center gap-0.5 pr-1.5 border-r border-zinc-700/60">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor("**", "**")}
                        title="Bold"
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor("*", "*")}
                        title="Italic"
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor("`", "`")}
                        title="Inline code"
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Code className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor("> ")}
                        title="Quote"
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Quote className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor("[[", "]]")}
                        title="WikiLink"
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Pinned AI Prompts */}
                    <div className="flex items-center gap-1 flex-wrap">
                      {(pinnedPrompts.length > 0
                        ? pinnedPrompts
                        : REWRITE_PRESETS.slice(0, 3).map((r, i) => ({
                            id: `fallback-${i}`,
                            name: r.label,
                            instruction: r.instruction,
                            targetLanguage: "",
                          }))
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={rewriteLoading}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            triggerAiRewriteOnRange(
                              {
                                start: selectionInfo.start,
                                end: selectionInfo.end,
                                selectedText: selectionInfo.text,
                                scope: "selection",
                              },
                              p.instruction,
                              p.targetLanguage || undefined,
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-300 font-medium transition cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          {p.name}
                        </button>
                      ))}
                    </div>

                    {/* Inline Custom Prompt Input */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!floatingAiPrompt.trim()) return;
                        const instr = floatingAiPrompt.trim();
                        setFloatingAiPrompt("");
                        triggerAiRewriteOnRange(
                          {
                            start: selectionInfo.start,
                            end: selectionInfo.end,
                            selectedText: selectionInfo.text,
                            scope: "selection",
                          },
                          instr,
                        );
                      }}
                      className="flex items-center gap-1 pl-1.5 border-l border-zinc-700/60"
                    >
                      <input
                        value={floatingAiPrompt}
                        onChange={(e) => setFloatingAiPrompt(e.target.value)}
                        placeholder="Ask AI to edit…"
                        className="w-32 sm:w-40 bg-zinc-950/90 border border-zinc-700/80 rounded-md px-2 py-0.5 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                      />
                    </form>
                  </div>
                )}

                {fmSplit && frontmatterFolded && (
                  <button
                    type="button"
                    onClick={() => setFrontmatterFolded(false)}
                    className="flex items-center justify-center gap-1.5 px-4 py-1 text-[10px] text-zinc-500 hover:text-zinc-300 transition cursor-pointer shrink-0"
                  >
                    <ChevronRight className="w-3 h-3" />
                    <span>Show YAML metadata ({fmSplit.fmLineCount} lines)</span>
                  </button>
                )}

                <div className="flex-1 flex min-h-0 relative overflow-hidden">
                  {/* Optional Synchronized Line-Number Gutter (off in calm Zen mode unless enabled) */}
                  {(typography.showLineNumbers || viewMode === "split") && (
                    <div
                      ref={gutterRef}
                      aria-hidden="true"
                      className="cortex-editor-gutter w-11 shrink-0 bg-[#09090c] border-r border-zinc-800/60 py-6 px-1.5 overflow-hidden text-right text-[11px] text-zinc-600"
                    >
                      {editorVisibleValue.split(/\r?\n/).map((lineText, idx) => {
                        const realLineNum = lineNumberOffset + idx + 1;
                        const isActive = activeCursorLine === realLineNum;
                        const isFmStart = !frontmatterFolded && fmSplit && realLineNum === 1;
                        const isHeading = /^#{1,6}\s+/.test(lineText);
                        return (
                          <div
                            key={realLineNum}
                            style={{ height: `${lineHeightPx}px`, lineHeight: `${lineHeightPx}px` }}
                            className={`flex items-center justify-end gap-0.5 pr-0.5 rounded-sm ${
                              isActive ? "bg-zinc-800/60 text-emerald-400 font-semibold" : ""
                            }`}
                          >
                            {isFmStart ? (
                              <button
                                type="button"
                                onClick={() => setFrontmatterFolded(true)}
                                title="Fold YAML frontmatter"
                                className="pointer-events-auto text-emerald-400 hover:text-emerald-300 cursor-pointer"
                              >
                                <ChevronDown className="w-3 h-3" />
                              </button>
                            ) : isHeading ? (
                              <span className="text-[9px] text-emerald-400/70 font-sans">&sect;</span>
                            ) : null}
                            <span>{realLineNum}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Centered Zen Writing Surface */}
                  <div className="flex-1 min-w-0 min-h-0 flex justify-center overflow-hidden bg-[#0b0b0e] relative">
                    {/* Floating In-Note Find & Replace Bar (Ctrl+F / Ctrl+H) */}
                    {findOpen && (
                      <div className="absolute top-3 right-4 z-30 w-80 sm:w-96 zen-floating-bar rounded-xl p-2 space-y-1.5 text-xs">
                        <div className="flex items-center gap-1">
                          <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0 ml-1" />
                          <input
                            ref={findInputRef}
                            value={findQuery}
                            onChange={(e) => {
                              setFindQuery(e.target.value);
                              setActiveMatchIndex(0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                jumpToMatch(
                                  e.shiftKey
                                    ? safeActiveMatchIndex - 1
                                    : safeActiveMatchIndex + 1,
                                );
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setFindOpen(false);
                                editorRef.current?.focus();
                              }
                            }}
                            placeholder="Find in document…"
                            className="flex-1 min-w-0 bg-transparent px-1.5 py-0.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                          />
                          <span className="text-[10px] font-mono text-zinc-500 tabular-nums px-1 shrink-0">
                            {findMatches.length > 0
                              ? `${safeActiveMatchIndex + 1}/${findMatches.length}`
                              : findQuery
                                ? "0/0"
                                : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() => setFindCaseSensitive((v) => !v)}
                            title="Match Case"
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                              findCaseSensitive
                                ? "bg-zinc-200 text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                            }`}
                          >
                            Aa
                          </button>
                          <button
                            type="button"
                            onClick={() => setFindRegex((v) => !v)}
                            title="Use Regular Expression"
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                              findRegex
                                ? "bg-zinc-200 text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                            }`}
                          >
                            .*
                          </button>
                          <button
                            type="button"
                            disabled={findMatches.length === 0}
                            onClick={() => jumpToMatch(safeActiveMatchIndex - 1)}
                            title="Previous Match (Shift+Enter)"
                            className="p-1 rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={findMatches.length === 0}
                            onClick={() => jumpToMatch(safeActiveMatchIndex + 1)}
                            title="Next Match (Enter)"
                            className="p-1 rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplaceOpen((v) => !v)}
                            title="Toggle Replace (Ctrl+H)"
                            className={`p-1 rounded cursor-pointer ${
                              replaceOpen
                                ? "bg-zinc-800 text-zinc-100"
                                : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                            }`}
                          >
                            <Replace className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFindOpen(false);
                              editorRef.current?.focus();
                            }}
                            title="Close (Esc)"
                            className="p-1 rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {replaceOpen && (
                          <div className="flex items-center gap-1 pt-1 border-t border-zinc-800/80">
                            <input
                              value={replaceQuery}
                              onChange={(e) => setReplaceQuery(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  replaceCurrentMatch();
                                }
                              }}
                              placeholder="Replace with…"
                              className="flex-1 min-w-0 bg-zinc-950/70 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
                            />
                            <button
                              type="button"
                              disabled={findMatches.length === 0}
                              onClick={replaceCurrentMatch}
                              className="px-2 py-1 rounded-md border border-zinc-700 bg-zinc-900 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              disabled={findMatches.length === 0}
                              onClick={replaceAllMatches}
                              className="px-2 py-1 rounded-md zen-btn-primary font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                            >
                              All
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div
                      className="relative w-full h-full"
                      style={{
                        maxWidth: viewMode === "zen" ? editorMeasureStyle : "100%",
                      }}
                    >
                      {useLayeredBackdrop && (
                        <div
                          ref={backdropRef}
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-0 w-full h-full px-6 sm:px-10 text-zinc-100 overflow-y-auto whitespace-pre-wrap break-words ${editorFontClass} ${
                            typography.typewriterMode && viewMode === "zen" ? "" : "py-7"
                          }`}
                          style={{
                            fontSize: `${typography.fontSize}px`,
                            lineHeight: typography.lineHeight,
                            ...(typography.typewriterMode && viewMode === "zen"
                              ? { paddingTop: "38vh", paddingBottom: "46vh" }
                              : {}),
                          }}
                          dangerouslySetInnerHTML={{ __html: backdropHtml }}
                        />
                      )}

                      <textarea
                        ref={editorRef}
                        value={editorVisibleValue}
                        onChange={(e) => handleVisibleEditorChange(e.target.value)}
                        onKeyDown={handleEditorKeyDown}
                        onClick={(e) => {
                          syncCursorLine(e.currentTarget);
                          syncSelectionInfo(e.currentTarget);
                        }}
                        onMouseUp={(e) => syncSelectionInfo(e.currentTarget)}
                        onKeyUp={(e) => {
                          syncCursorLine(e.currentTarget);
                          syncSelectionInfo(e.currentTarget);
                        }}
                        onSelect={(e) => syncSelectionInfo(e.currentTarget)}
                        onScroll={(e) => {
                          const top = e.currentTarget.scrollTop;
                          if (gutterRef.current) gutterRef.current.scrollTop = top;
                          if (backdropRef.current) backdropRef.current.scrollTop = top;
                        }}
                        onDrop={async (e) => {
                          const file = e.dataTransfer?.files?.[0];
                          if (file && !file.name.endsWith(".md")) {
                            e.preventDefault();
                            const embed = await onUploadAttachment(file);
                            if (embed) insertAtCursor(`\n${embed}\n`);
                          }
                        }}
                        spellCheck
                        placeholder="Start writing… Highlight any text for AI inline edits, type / for blocks, or [[ to link notes."
                        className={`relative z-10 w-full h-full resize-none bg-transparent px-6 sm:px-10 placeholder:text-zinc-600 focus:outline-none overflow-y-auto ${editorFontClass} ${
                          useLayeredBackdrop ? "zen-editor-textarea-layered" : "text-zinc-100"
                        } ${
                          typography.typewriterMode && viewMode === "zen" ? "" : "py-7"
                        } ${
                          viewMode === "split"
                            ? "whitespace-pre overflow-x-auto"
                            : "whitespace-pre-wrap break-words"
                        }`}
                        style={{
                          fontSize: `${typography.fontSize}px`,
                          lineHeight: typography.lineHeight,
                          ...(typography.typewriterMode && viewMode === "zen"
                            ? { paddingTop: "38vh", paddingBottom: "46vh" }
                            : {}),
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Paragraph Focus / Typewriter Indicator Pill */}
                {(typography.focusParagraph || typography.typewriterMode) && viewMode === "zen" && (
                  <div className="pointer-events-none absolute bottom-3 right-4 px-2.5 py-1 rounded-full border border-zinc-800 bg-zinc-950/85 text-[10px] text-zinc-400 font-mono">
                    {[
                      typography.focusParagraph ? `Focus L${activeCursorLine}` : null,
                      typography.typewriterMode ? "Typewriter" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                )}

                {wikiSuggestions.length > 0 && (
                  <div className="absolute left-6 bottom-4 z-20 w-72 rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
                    <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
                      Link Note [[WikiLink]]
                    </div>
                    {wikiSuggestions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyWikiSuggestion(s.title)}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-zinc-800/80 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-zinc-100 font-medium truncate">
                          {s.title}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 truncate">
                          {s.relPath}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {slashSuggestions.length > 0 && (
                  <div className="absolute left-6 bottom-4 z-20 w-64 rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
                    <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
                      Slash Commands
                    </div>
                    {slashSuggestions.map((s) => (
                      <button
                        key={s.cmd}
                        type="button"
                        onClick={() => applySlashCommand(s.snippet)}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-zinc-800/80 flex items-center justify-between cursor-pointer"
                      >
                        <span className="text-zinc-200">{s.label}</span>
                        <span className="font-mono text-[10px] text-emerald-400">
                          {s.cmd}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(viewMode === "preview" || viewMode === "split") && (
              <div
                ref={previewRef}
                className={`overflow-y-auto px-6 sm:px-10 py-7 bg-[#0d0d11] relative ${
                  viewMode === "split" ? "w-1/2" : "flex-1"
                }`}
              >
                <div
                  className={`cortex-prose mx-auto ${editorFontClass} ${
                    activeFont.isSerif ? "cortex-prose-editorial" : ""
                  }`}
                  style={{
                    maxWidth: editorMeasureStyle,
                    fontSize: `${typography.fontSize}px`,
                    lineHeight: typography.lineHeight,
                  }}
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
                {hoveredWikiPreview && (
                  <div
                    style={{
                      position: "fixed",
                      left: `${hoveredWikiPreview.x}px`,
                      top: `${hoveredWikiPreview.y}px`,
                    }}
                    className="pointer-events-none z-50 w-68 rounded-xl border border-emerald-500/35 bg-zinc-950/95 p-3 shadow-2xl space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-zinc-100 truncate">
                        {hoveredWikiPreview.title}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] text-emerald-300 uppercase">
                        {hoveredWikiPreview.objectType}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-zinc-500 truncate">
                      {hoveredWikiPreview.relPath} • {hoveredWikiPreview.wordCount} words
                    </div>
                    {hoveredWikiPreview.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {hoveredWikiPreview.tags.slice(0, 5).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] text-zinc-400"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Editorial Critique / Margin Comments Side Drawer */}
        {critiqueOpen && (
          <aside className="w-80 xl:w-88 shrink-0 border-l border-zinc-800/80 bg-[#0d0d11] flex flex-col min-h-0 z-20">
            <div className="px-3.5 py-2.5 border-b border-zinc-800/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <MessageSquareQuote className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                <span className="text-xs font-semibold text-zinc-100 truncate">
                  Editorial Critique
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  ({critiqueComments.length})
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={critiqueLoading}
                  onClick={runEditorialCritique}
                  title="Re-run editorial review"
                  className="px-2 py-0.5 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-[10px] text-zinc-300 cursor-pointer disabled:opacity-50"
                >
                  {critiqueLoading ? "…" : "Re-scan"}
                </button>
                <button
                  type="button"
                  onClick={() => setCritiqueOpen(false)}
                  className="p-1 rounded text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {critiqueMeta?.fallbackWarning && (
              <div className="px-3 py-1.5 border-b border-zinc-800/70 bg-zinc-950/60 text-[10px] text-zinc-400">
                {critiqueMeta.fallbackWarning}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
              {critiqueLoading ? (
                <div className="py-10 text-center text-zinc-500 text-xs">
                  Analyzing prose structure, clarity, and conciseness…
                </div>
              ) : critiqueError ? (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300 text-[11px]">
                  {critiqueError}
                </div>
              ) : critiqueComments.length === 0 ? (
                <div className="py-10 text-center text-zinc-500 text-xs space-y-1">
                  <p>No active margin notes.</p>
                  <p className="text-[11px]">Click Re-scan after editing to review again.</p>
                </div>
              ) : (
                critiqueComments.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border zen-critique-card p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-1.5 py-0.5 rounded border border-zinc-700 bg-zinc-900 text-[9px] font-mono uppercase tracking-wider text-zinc-300">
                        {item.category}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCritiqueComments((prev) => prev.filter((c) => c.id !== item.id))
                        }
                        title="Dismiss comment"
                        className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    <blockquote className="border-l-2 border-zinc-700 pl-2 text-[11px] font-mono text-zinc-400 line-clamp-3">
                      “{item.quote}”
                    </blockquote>
                    <p className="text-[11px] text-zinc-200 leading-relaxed">{item.comment}</p>
                    {item.suggestion && (
                      <div className="rounded-md border zen-critique-suggestion px-2 py-1 text-[11px] font-mono">
                        &rarr; {item.suggestion}
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => applyCritiqueFix(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md zen-btn-primary font-semibold text-[10px] cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3" />
                        Fix Inline
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Calm Zen Status & Connections Footer */}
      <div className="border-t border-zinc-800/70 bg-[#0d0d11] shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px]">
          {/* Left: Real-time Writing Metrics, Target, Sprint Timer & Glossary */}
          <div className="flex items-center gap-3 text-zinc-500 tabular-nums">
            <span>
              {writingMetrics.wordCount}
              {typography.wordGoal > 0 ? ` / ${typography.wordGoal}` : ""} words
            </span>
            <span className="hidden sm:inline">{writingMetrics.readingTimeMin} min read</span>
            <span
              className="hidden md:inline"
              title={`Flesch readability ${writingMetrics.readabilityScore}/100 · avg ${writingMetrics.avgSentenceLength} words/sentence`}
            >
              {writingMetrics.readabilityLabel}
            </span>

            {/* Minimalist Focus Sprint Timer */}
            <div className="hidden sm:inline-flex items-center gap-1 border-l border-zinc-800/80 pl-2.5">
              <button
                type="button"
                onClick={() => {
                  if (sprintRemainingSec === 0) {
                    setSprintRemainingSec(sprintPresetMin * 60);
                    setSprintRunning(true);
                  } else {
                    setSprintRunning((v) => !v);
                  }
                }}
                title={sprintRunning ? "Pause focus sprint" : "Start writing sprint"}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] transition cursor-pointer ${
                  sprintRunning
                    ? "bg-zinc-800 text-zinc-100 font-semibold"
                    : "text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900"
                }`}
              >
                <Timer className="w-3 h-3" />
                <span>
                  {String(Math.floor(sprintRemainingSec / 60)).padStart(2, "0")}:
                  {String(sprintRemainingSec % 60).padStart(2, "0")}
                </span>
              </button>
              {!sprintRunning && (
                <button
                  type="button"
                  onClick={() => {
                    const nextPreset: 15 | 25 = sprintPresetMin === 15 ? 25 : 15;
                    setSprintPresetMin(nextPreset);
                    setSprintRemainingSec(nextPreset * 60);
                  }}
                  title="Switch sprint preset (15m / 25m)"
                  className="text-[10px] font-mono text-zinc-600 hover:text-zinc-300 px-1 cursor-pointer"
                >
                  {sprintPresetMin}m
                </button>
              )}
              {(sprintRunning || sprintRemainingSec !== sprintPresetMin * 60) && (
                <button
                  type="button"
                  onClick={() => {
                    setSprintRunning(false);
                    setSprintRemainingSec(sprintPresetMin * 60);
                  }}
                  title="Reset sprint timer"
                  className="text-zinc-600 hover:text-zinc-200 p-0.5 cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                </button>
              )}
            </div>

            {writingProfile && writingProfile.styleGuide !== "none" && (
              <button
                type="button"
                onClick={onOpenWritingStudio}
                className="hidden lg:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200 capitalize cursor-pointer"
                title="Active Workspace Style Guide"
              >
                {writingProfile.styleGuide}
              </button>
            )}
            {writingMetrics.glossaryAlerts.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  triggerDocumentRewrite(
                    "Proofread and strictly enforce workspace terminology glossary consistency.",
                  )
                }
                title="Click to fix glossary terminology with inline tracked diff"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" />
                {writingMetrics.glossaryAlerts.length} glossary{" "}
                {writingMetrics.glossaryAlerts.length === 1 ? "term" : "terms"}
              </button>
            )}
          </div>

          {/* Right: Discreet Connected Knowledge Inspector Toggles */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {onRequestCritique && (
              <button
                type="button"
                onClick={() => {
                  if (critiqueOpen) setCritiqueOpen(false);
                  else if (critiqueComments.length > 0) setCritiqueOpen(true);
                  else runEditorialCritique();
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition cursor-pointer shrink-0 ${
                  critiqueOpen
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
                title="Editorial Critique & Margin Comments"
              >
                <MessageSquareQuote className="w-3 h-3" />
                <span className="hidden sm:inline">
                  Critique{critiqueComments.length > 0 ? ` (${critiqueComments.length})` : ""}
                </span>
              </button>
            )}
            {(
              [
                { id: "outline", label: `Outline (${headings.length})`, icon: ListTree },
                { id: "backlinks", label: `Links (${backlinks.length})`, icon: Link2 },
                { id: "mentions", label: `Mentions (${unlinkedMentions.length})`, icon: Plus },
                { id: "related", label: `Related (${relatedNotes.length})`, icon: Sparkles },
                { id: "history", label: `History (${versions.length})`, icon: History },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const open = inspectorTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInspectorTab(open ? null : t.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition cursor-pointer shrink-0 ${
                    open
                      ? "bg-zinc-800 text-zinc-100 font-medium"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
            {inspectorTab && (
              <button
                type="button"
                onClick={() => setInspectorTab(null)}
                className="text-zinc-500 hover:text-zinc-200 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {inspectorTab && (
          <div className="max-h-44 overflow-y-auto p-3 text-xs space-y-2">
            {inspectorTab === "backlinks" && (
              <>
                {backlinks.length === 0 ? (
                  <p className="text-zinc-500">
                    No other notes link to <code className="text-zinc-300">[[{activeNote.title}]]</code> yet.
                  </p>
                ) : (
                  backlinks.map((bl) => (
                    <div
                      key={bl.id}
                      onClick={() => onOpenNoteById(bl.source_note_id, bl.line_number)}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 hover:border-emerald-500/40 px-3 py-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-zinc-200 font-medium">
                        <span>{bl.source_title}</span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {bl.source_path}#L{bl.line_number}
                        </span>
                      </div>
                      <p className="text-zinc-400 mt-1 line-clamp-2">{bl.context_snippet}</p>
                    </div>
                  ))
                )}
              </>
            )}

            {inspectorTab === "mentions" && (
              <>
                {unlinkedMentions.length === 0 ? (
                  <p className="text-zinc-500">No unlinked mentions found.</p>
                ) : (
                  unlinkedMentions.map((m, idx) => (
                    <div
                      key={`${m.sourceNoteId}-${m.lineNumber}-${idx}`}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 flex items-center justify-between gap-3"
                    >
                      <div
                        className="min-w-0 flex-1 cursor-pointer"
                        onClick={() => onOpenNoteById(m.sourceNoteId, m.lineNumber)}
                      >
                        <div className="text-zinc-200 font-medium">
                          {m.sourceTitle}{" "}
                          <span className="font-mono text-[10px] text-zinc-500">
                            L{m.lineNumber}
                          </span>
                        </div>
                        <p className="text-zinc-400 truncate">{m.snippet}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLinkMention(m)}
                        className="shrink-0 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                      >
                        Link [[{activeNote.title}]]
                      </button>
                    </div>
                  ))
                )}
              </>
            )}

            {inspectorTab === "related" && (
              <>
                {relatedNotes.length === 0 ? (
                  <p className="text-zinc-500">No semantically related notes indexed yet.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {relatedNotes.map((r) => (
                      <button
                        key={r.noteId}
                        type="button"
                        onClick={() => onOpenNoteById(r.noteId)}
                        className="text-left rounded-lg border border-zinc-800/80 bg-zinc-950/70 hover:border-blue-500/40 px-3 py-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-zinc-200 truncate">
                            {r.title}
                          </span>
                          <span className="text-[10px] text-blue-400 shrink-0">
                            {Math.round(r.score * 100)}%
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                          {r.relPath}
                        </div>
                        {r.sharedConcepts && r.sharedConcepts.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {r.sharedConcepts.slice(0, 3).map((concept) => (
                              <span
                                key={concept}
                                className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[9px]"
                              >
                                {concept}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {inspectorTab === "outline" && (
              <>
                {headings.length === 0 ? (
                  <p className="text-zinc-500">No headings in this note.</p>
                ) : (
                  <div className="space-y-1">
                    {headings.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => onOpenNoteById(activeNote.id, h.start_line)}
                        style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
                        className="w-full text-left py-1 rounded hover:bg-zinc-900 text-zinc-300 flex items-center justify-between cursor-pointer"
                      >
                        <span>{h.text}</span>
                        <span className="text-[10px] font-mono text-zinc-600 pr-2">
                          L{h.start_line}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {inspectorTab === "history" && (
              <>
                {versions.length === 0 ? (
                  <p className="text-zinc-500">
                    No previous snapshots yet. Snapshots are created automatically on edits and AI updates.
                  </p>
                ) : (
                  versions.map((v) => (
                    <div
                      key={v.id}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-zinc-200 font-medium">
                          {v.summary}{" "}
                          <span className="text-[10px] text-zinc-500">
                            by {v.created_by} • {new Date(v.created_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">
                          SHA {v.sha256.slice(0, 12)} • {v.size_bytes} bytes
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openVersionDiff(v)}
                          title="Compare current draft against this snapshot with inline tracked diff"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                        >
                          <GitCompareArrows className="w-3 h-3" /> Diff
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedVersion(v)}
                          className="px-2 py-1 rounded border border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white cursor-pointer"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onRestoreVersion(v.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Restore
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Snapshot Viewer Modal */}
      {selectedVersion && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setSelectedVersion(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-[#111114] p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm text-zinc-100">
                  Snapshot: {selectedVersion.summary}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  {new Date(selectedVersion.created_at).toLocaleString()} •{" "}
                  {selectedVersion.created_by}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVersion(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="max-h-80 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 whitespace-pre-wrap">
              {selectedVersion.content}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedVersion(null)}
                className="px-3 py-1.5 rounded-lg border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => openVersionDiff(selectedVersion)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-100 cursor-pointer"
              >
                <GitCompareArrows className="w-3.5 h-3.5" /> Visual Diff
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = selectedVersion.id;
                  setSelectedVersion(null);
                  await onRestoreVersion(id);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                Restore This Version
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compare with Another Note Modal */}
      {compareModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#111114] p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitCompareArrows className="w-4 h-4 text-zinc-300" />
                <h3 className="font-semibold text-sm text-zinc-100">
                  Compare with Another Note
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-zinc-400">
              Select a note to open an inline word/sentence tracked-changes diff against{" "}
              <strong className="text-zinc-200">{activeNote.title}</strong>. You can cherry-pick any changes you want to adopt.
            </p>
            <input
              value={compareFilter}
              onChange={(e) => setCompareFilter(e.target.value)}
              placeholder="Filter workspace notes…"
              autoFocus
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
            />
            <div className="max-h-64 overflow-y-auto space-y-1">
              {workspaceNotes
                .filter(
                  (n) =>
                    !n.isTrashed &&
                    n.id !== activeNote.id &&
                    (!compareFilter.trim() ||
                      n.title.toLowerCase().includes(compareFilter.toLowerCase()) ||
                      n.relPath.toLowerCase().includes(compareFilter.toLowerCase())),
                )
                .slice(0, 30)
                .map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    disabled={compareLoading}
                    onClick={() => openCompareWithNote(n)}
                    className="w-full text-left px-3 py-2 rounded-lg border border-zinc-800/70 bg-zinc-950/60 hover:bg-zinc-900 flex items-center justify-between gap-2 text-xs cursor-pointer disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="text-zinc-100 font-medium truncate">{n.title}</div>
                      <div className="text-[10px] font-mono text-zinc-500 truncate">
                        {n.relPath}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                      {n.wordCount}w
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Sync Conflict Resolution Modal (Interactive Hunk-by-Hunk 3-Way Merge) */}
      {conflict && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-amber-500/40 bg-[#111114] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-zinc-100">
                  3-Way Conflict Merge — {conflict.title}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  The file <code className="text-zinc-200">{conflict.relPath}</code> changed on
                  the server (SHA <code className="text-zinc-300">{conflict.serverSha256.slice(0, 10)}</code>) while you had unsaved edits. Pick Mine, Server, or Both per differing block.
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-xs">
              {mergeHunks.map((h) => {
                if (h.same) {
                  return (
                    <div
                      key={h.index}
                      className="rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-3 py-2 font-mono text-[11px] text-zinc-500 whitespace-pre-wrap line-clamp-2"
                    >
                      {h.localText}
                    </div>
                  );
                }
                const choice = hunkChoices[h.index] || "both";
                return (
                  <div
                    key={h.index}
                    className="rounded-xl border border-amber-500/35 bg-zinc-950/85 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-amber-300">
                        Conflict Hunk #{h.index + 1}
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[10px]">
                        {(
                          [
                            ["local", "Keep Mine"],
                            ["server", "Take Server"],
                            ["both", "Keep Both"],
                          ] as const
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() =>
                              setHunkChoices((prev) => ({ ...prev, [h.index]: k }))
                            }
                            className={`px-2 py-0.5 rounded cursor-pointer ${
                              choice === k
                                ? "bg-amber-500 text-zinc-950 font-semibold"
                                : "text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
                        <div className="text-[10px] font-semibold text-emerald-400 mb-1">
                          Your Draft
                        </div>
                        <pre className="font-mono text-[11px] text-zinc-200 whitespace-pre-wrap max-h-36 overflow-y-auto">
                          {h.localText || "(removed)"}
                        </pre>
                      </div>
                      <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 p-2">
                        <div className="text-[10px] font-semibold text-blue-400 mb-1">
                          Server Copy
                        </div>
                        <pre className="font-mono text-[11px] text-zinc-200 whitespace-pre-wrap max-h-36 overflow-y-auto">
                          {h.serverText || "(removed)"}
                        </pre>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => onResolveConflict("server")}
                className="px-3.5 py-2 rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-300 text-xs font-medium hover:bg-blue-500/20 cursor-pointer"
              >
                Accept Full Server Copy
              </button>
              <button
                type="button"
                onClick={() => onResolveConflict("merge", buildHunkMergedText())}
                className="px-3.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/25 cursor-pointer"
              >
                Apply Selected Hunk Merge
              </button>
              <button
                type="button"
                onClick={() => onResolveConflict("local")}
                className="px-3.5 py-2 rounded-lg bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
              >
                Overwrite Server With Mine
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zen AI Edit Command Picker (Ctrl+I) — flows straight into InlineDiffReview */}
      {rewriteOpen && rewriteRange && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRewriteOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#111114] p-5 space-y-3.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  Zen AI Edit ({rewriteRange.scope === "document" ? "Full Document" : "Selection"})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRewriteOpen(false);
                    onOpenWritingStudio();
                  }}
                  className="text-[11px] text-emerald-400 hover:underline cursor-pointer"
                >
                  Customize Prompts
                </button>
                <button
                  type="button"
                  onClick={() => setRewriteOpen(false)}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] text-zinc-500">
                Target prose ({rewriteRange.selectedText.length} chars) — results open as inline tracked changes
              </div>
              <pre className="max-h-24 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-sans text-xs text-zinc-300 whitespace-pre-wrap">
                {rewriteRange.selectedText || "(empty selection)"}
              </pre>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(writingPrompts.length > 0
                ? writingPrompts.slice(0, 10)
                : REWRITE_PRESETS.map((r, i) => ({
                    id: `preset-${i}`,
                    name: r.label,
                    instruction: r.instruction,
                    targetLanguage: "",
                  }))
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    runInlineRewrite(preset.instruction, preset.targetLanguage || undefined)
                  }
                  disabled={rewriteLoading}
                  className="px-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-emerald-500/50 hover:text-emerald-300 text-[11px] text-zinc-300 transition cursor-pointer"
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runInlineRewrite();
              }}
              className="flex gap-2"
            >
              <input
                value={rewriteInstruction}
                onChange={(e) => setRewriteInstruction(e.target.value)}
                placeholder="Describe how to refine, rewrite, or translate this prose..."
                autoFocus
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={rewriteLoading || !rewriteRange.selectedText.trim()}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {rewriteLoading ? "Editing…" : "Review Diff"}
              </button>
            </form>

            {rewriteError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {rewriteError}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

