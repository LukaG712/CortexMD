"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCheck,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { getZenFontOption } from "@/lib/fonts";
import {
  applyProseDiffDecisions,
  computeProseDiff,
} from "@/lib/prose-diff";
import { DiffGranularity, ZenTypographySettings } from "@/lib/types";

interface InlineDiffReviewProps {
  originalText: string;
  revisedText: string;
  instruction: string;
  initialGranularity: DiffGranularity;
  typography: ZenTypographySettings;
  scope: "selection" | "document";
  fallbackWarning?: string;
  providerUsed?: string;
  busy?: boolean;
  onApply: (resolvedText: string) => void;
  onDiscard: () => void;
  onRetry?: (newInstruction: string, granularity: DiffGranularity) => Promise<void>;
}

const MEASURE_MAX: Record<ZenTypographySettings["measure"], string> = {
  narrow: "60ch",
  medium: "72ch",
  wide: "88ch",
  full: "100%",
};

export function InlineDiffReview({
  originalText,
  revisedText,
  instruction,
  initialGranularity,
  typography,
  scope,
  fallbackWarning,
  providerUsed,
  busy = false,
  onApply,
  onDiscard,
  onRetry,
}: InlineDiffReviewProps) {
  const [granularity, setGranularity] = useState<DiffGranularity>(initialGranularity);
  const [decisions, setDecisions] = useState<Record<string, "accepted" | "rejected">>({});
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [refineInput, setRefineInput] = useState(instruction);

  useEffect(() => {
    setRefineInput(instruction);
    setDecisions({});
    setFocusedIndex(0);
  }, [originalText, revisedText, instruction]);

  const diff = useMemo(
    () => computeProseDiff(originalText, revisedText, granularity),
    [originalText, revisedText, granularity],
  );

  // Reset per-hunk decisions cleanly when granularity changes
  function handleChangeGranularity(next: DiffGranularity) {
    setGranularity(next);
    setDecisions({});
    setFocusedIndex(0);
  }

  const hunks = diff.hunks;
  const focusedHunk = hunks[focusedIndex] || null;
  const acceptedCount = hunks.filter((h) => decisions[h.id] === "accepted").length;
  const rejectedCount = hunks.filter((h) => decisions[h.id] === "rejected").length;
  const resolvedCount = acceptedCount + rejectedCount;

  function setHunkDecision(hunkId: string, decision: "accepted" | "rejected") {
    setDecisions((prev) => ({ ...prev, [hunkId]: decision }));
    // Auto-advance focus to next pending hunk for smooth Zen Editor flow
    const nextPendingIdx = hunks.findIndex(
      (h, idx) => idx > focusedIndex && !decisions[h.id] && h.id !== hunkId,
    );
    if (nextPendingIdx >= 0) {
      setFocusedIndex(nextPendingIdx);
    }
  }

  function handleAcceptAll() {
    const next: Record<string, "accepted" | "rejected"> = {};
    for (const h of hunks) next[h.id] = "accepted";
    setDecisions(next);
  }

  function handleRejectAll() {
    const next: Record<string, "accepted" | "rejected"> = {};
    for (const h of hunks) next[h.id] = "rejected";
    setDecisions(next);
  }

  function handleApplyResolved() {
    const finalText = applyProseDiffDecisions(diff, decisions, "accept");
    onApply(finalText);
  }

  // Keyboard-driven review: Tab/Shift+Tab to move, Y accept, N reject, Esc discard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onDiscard();
        return;
      }
      if (hunks.length === 0) return;
      if (e.key === "Tab") {
        e.preventDefault();
        setFocusedIndex((prev) =>
          e.shiftKey ? (prev - 1 + hunks.length) % hunks.length : (prev + 1) % hunks.length,
        );
      } else if ((e.key === "y" || e.key === "Y") && focusedHunk) {
        e.preventDefault();
        setHunkDecision(focusedHunk.id, "accepted");
      } else if ((e.key === "n" || e.key === "N") && focusedHunk) {
        e.preventDefault();
        setHunkDecision(focusedHunk.id, "rejected");
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleApplyResolved();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Group contiguous tokens by hunkId so each hunk gets inline Accept/Reject controls
  const renderedSegments = useMemo(() => {
    const segments: Array<
      | { kind: "equal"; text: string; key: string }
      | {
          kind: "hunk";
          hunkId: string;
          hunkIdx: number;
          deleted: string;
          inserted: string;
          key: string;
        }
    > = [];

    let i = 0;
    let hunkCounter = 0;
    while (i < diff.tokens.length) {
      const tok = diff.tokens[i];
      if (tok.type === "equal") {
        segments.push({ kind: "equal", text: tok.text, key: `eq-${i}` });
        i++;
        continue;
      }
      const hunkId = tok.hunkId || `h-${i}`;
      let deleted = "";
      let inserted = "";
      while (i < diff.tokens.length && diff.tokens[i].hunkId === hunkId) {
        if (diff.tokens[i].type === "delete") deleted += diff.tokens[i].text;
        else if (diff.tokens[i].type === "insert") inserted += diff.tokens[i].text;
        i++;
      }
      segments.push({
        kind: "hunk",
        hunkId,
        hunkIdx: hunkCounter++,
        deleted,
        inserted,
        key: hunkId,
      });
    }
    return segments;
  }, [diff.tokens]);

  const fontClass = getZenFontOption(typography.fontFamily).className;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0b0b0e]">
      {/* Top Tracked-Changes Review Bar */}
      <div className="px-4 py-2.5 border-b border-zinc-800/80 bg-[#111114] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-medium shrink-0">
            <Sparkles className="w-3 h-3" />
            {scope === "document" ? "Document Review" : "Inline Review"}
          </span>
          <span className="text-xs text-zinc-200 truncate max-w-[260px]" title={instruction}>
            {instruction}
          </span>
          <span className="hidden sm:inline text-[11px] text-zinc-500 font-mono tabular-nums">
            +{diff.stats.addedWords}w / -{diff.stats.removedWords}w · {resolvedCount}/{hunks.length} reviewed
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Writer-focused Diff Level Switcher (Word / Sentence / Char) */}
          <div
            className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]"
            title="Switch diff granularity (Zen Editor diff levels)"
          >
            {(["word", "sentence", "char"] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => handleChangeGranularity(lvl)}
                className={`px-2 py-0.5 rounded-md capitalize transition cursor-pointer ${
                  granularity === lvl
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleAcceptAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-emerald-300 text-[11px] font-medium cursor-pointer"
            title="Mark all changes accepted"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Accept All
          </button>

          <button
            type="button"
            onClick={handleRejectAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-[11px] cursor-pointer"
            title="Mark all changes rejected"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Keep Original
          </button>

          <button
            type="button"
            onClick={handleApplyResolved}
            disabled={busy}
            className="framer-press inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            title="Commit accepted changes (Ctrl+Enter)"
          >
            <Check className="w-3.5 h-3.5" />
            Apply Changes
          </button>

          <button
            type="button"
            onClick={onDiscard}
            className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            title="Discard review (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Optional Refine Instruction Bar & Provider Notice */}
      <div className="px-4 py-2 border-b border-zinc-800/60 bg-[#0d0d11] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        {onRetry ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!refineInput.trim() || busy) return;
              await onRetry(refineInput.trim(), granularity);
            }}
            className="flex-1 flex items-center gap-2 min-w-[240px]"
          >
            <input
              value={refineInput}
              onChange={(e) => setRefineInput(e.target.value)}
              placeholder="Refine AI instruction and re-diff..."
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={busy || !refineInput.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-[11px] font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
              {busy ? "Rewriting..." : "Re-run"}
            </button>
          </form>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2 text-[11px] text-zinc-500">
          {providerUsed && (
            <span className="font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
              {providerUsed}
            </span>
          )}
          <span className="hidden lg:inline">
            Shortcuts: <kbd className="font-mono text-zinc-300">Tab</kbd> next ·{" "}
            <kbd className="font-mono text-zinc-300">Y</kbd> accept ·{" "}
            <kbd className="font-mono text-zinc-300">N</kbd> reject ·{" "}
            <kbd className="font-mono text-zinc-300">Ctrl+Enter</kbd> apply
          </span>
        </div>
      </div>

      {fallbackWarning && (
        <div className="mx-6 mt-3 px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-300 text-[11px] shrink-0">
          {fallbackWarning}
        </div>
      )}

      {/* Prose Tracked-Changes Canvas */}
      <div className="flex-1 overflow-y-auto px-6 sm:px-10 py-8">
        <div
          className={`mx-auto whitespace-pre-wrap break-words text-zinc-100 ${fontClass}`}
          style={{
            maxWidth: MEASURE_MAX[typography.measure],
            fontSize: `${typography.fontSize}px`,
            lineHeight: typography.lineHeight,
          }}
        >
          {hunks.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-200">
                No changes needed — your prose is already clean!
              </p>
              <p className="text-xs text-zinc-400">
                Try a different instruction above (e.g. &ldquo;Tighten&rdquo;, &ldquo;Executive Tone&rdquo;, or &ldquo;Convert to Bullets&rdquo;).
              </p>
            </div>
          ) : (
            renderedSegments.map((seg) => {
              if (seg.kind === "equal") {
                return <React.Fragment key={seg.key}>{seg.text}</React.Fragment>;
              }

              const decision = decisions[seg.hunkId];
              const isFocused = focusedIndex === seg.hunkIdx;

              if (decision === "accepted") {
                return (
                  <span
                    key={seg.key}
                    onClick={() => {
                      setFocusedIndex(seg.hunkIdx);
                      setDecisions((prev) => {
                        const next = { ...prev };
                        delete next[seg.hunkId];
                        return next;
                      });
                    }}
                    title="Accepted change — click to undo decision"
                    className={`rounded px-0.5 bg-emerald-500/10 border-b border-emerald-500/40 cursor-pointer transition ${
                      isFocused ? "zen-diff-hunk-focused" : ""
                    }`}
                  >
                    {seg.inserted || (
                      <span className="text-[10px] font-mono text-emerald-400/70 px-1">
                        [deleted]
                      </span>
                    )}
                  </span>
                );
              }

              if (decision === "rejected") {
                return (
                  <span
                    key={seg.key}
                    onClick={() => {
                      setFocusedIndex(seg.hunkIdx);
                      setDecisions((prev) => {
                        const next = { ...prev };
                        delete next[seg.hunkId];
                        return next;
                      });
                    }}
                    title="Kept original — click to undo decision"
                    className={`rounded px-0.5 bg-zinc-800/60 border-b border-zinc-600 cursor-pointer transition ${
                      isFocused ? "zen-diff-hunk-focused" : ""
                    }`}
                  >
                    {seg.deleted || (
                      <span className="text-[10px] font-mono text-zinc-500 px-1">
                        [skipped]
                      </span>
                    )}
                  </span>
                );
              }

              return (
                <span
                  key={seg.key}
                  onClick={() => setFocusedIndex(seg.hunkIdx)}
                  className={`inline group relative rounded cursor-pointer ${
                    isFocused ? "zen-diff-hunk-focused" : ""
                  }`}
                >
                  {seg.deleted && <del className="zen-diff-del">{seg.deleted}</del>}
                  {seg.inserted && <ins className="zen-diff-ins">{seg.inserted}</ins>}
                  <span className="inline-flex items-center gap-0.5 ml-1 align-middle select-none font-sans">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHunkDecision(seg.hunkId, "accepted");
                      }}
                      title="Accept this change (Y)"
                      className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-zinc-950 shadow-sm cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHunkDecision(seg.hunkId, "rejected");
                      }}
                      title="Reject and keep original (N)"
                      className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-zinc-800 hover:bg-rose-600 text-zinc-200 hover:text-white shadow-sm cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                </span>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
