"use client";

import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  DiffGranularity,
  WritingGlossaryEntry,
  WritingProfileItem,
  WritingPromptItem,
} from "@/lib/types";

interface WritingStudioModalProps {
  open: boolean;
  prompts: WritingPromptItem[];
  profile: WritingProfileItem | null;
  onClose: () => void;
  onCreatePrompt: (input: {
    name: string;
    category: WritingPromptItem["category"];
    instruction: string;
    targetLanguage?: string;
    isPinned?: boolean;
  }) => Promise<void>;
  onUpdatePrompt: (
    id: string,
    patch: Partial<{
      name: string;
      category: WritingPromptItem["category"];
      instruction: string;
      targetLanguage: string;
      isPinned: boolean;
    }>,
  ) => Promise<void>;
  onDeletePrompt: (id: string) => Promise<void>;
  onSaveProfile: (
    patch: Partial<Omit<WritingProfileItem, "workspaceId" | "updatedAt">>,
  ) => Promise<void>;
}

const STYLE_GUIDES: Array<{ id: WritingProfileItem["styleGuide"]; label: string; desc: string }> = [
  { id: "none", label: "None (Natural)", desc: "No preset style constraints" },
  { id: "executive", label: "Concise Executive", desc: "Active voice, lead with takeaways, zero fluff" },
  { id: "editorial", label: "Editorial / Essay", desc: "Vivid rhythm, smooth transitions, clear thesis" },
  { id: "technical", label: "Technical Docs", desc: "Precise terms, imperative steps, strict Markdown" },
  { id: "apa", label: "APA Academic", desc: "Formal scholarly voice, no contractions" },
  { id: "chicago", label: "Chicago Manual", desc: "Serial commas, literary polish & consistency" },
  { id: "conversational", label: "Warm & Conversational", desc: "Approachable, crisp, human prose" },
];

export function WritingStudioModal({
  open,
  prompts,
  profile,
  onClose,
  onCreatePrompt,
  onUpdatePrompt,
  onDeletePrompt,
  onSaveProfile,
}: WritingStudioModalProps) {
  const [tab, setTab] = useState<"prompts" | "style">("prompts");

  // New prompt form
  const [name, setName] = useState("");
  const [category, setCategory] = useState<WritingPromptItem["category"]>("custom");
  const [instruction, setInstruction] = useState("");
  const [targetLanguage, setTargetLanguage] = useState("");
  const [isPinned, setIsPinned] = useState(true);
  const [creating, setCreating] = useState(false);

  // Style & memory form
  const [styleGuide, setStyleGuide] = useState<WritingProfileItem["styleGuide"]>("none");
  const [tone, setTone] = useState("clear");
  const [voiceRules, setVoiceRules] = useState("");
  const [defaultDiffLevel, setDefaultDiffLevel] = useState<DiffGranularity>("word");
  const [glossary, setGlossary] = useState<WritingGlossaryEntry[]>([]);
  const [newTerm, setNewTerm] = useState("");
  const [newAvoid, setNewAvoid] = useState("");
  const [newNote, setNewNote] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setStyleGuide(profile.styleGuide);
    setTone(profile.tone);
    setVoiceRules(profile.voiceRules);
    setDefaultDiffLevel(profile.defaultDiffLevel);
    setGlossary(profile.glossary || []);
  }, [profile, open]);

  if (!open) return null;

  async function handleAddPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !instruction.trim() || creating) return;
    setCreating(true);
    try {
      await onCreatePrompt({
        name: name.trim(),
        category,
        instruction: instruction.trim(),
        targetLanguage: category === "translate" ? targetLanguage.trim() : "",
        isPinned,
      });
      setName("");
      setInstruction("");
      setTargetLanguage("");
      setCategory("custom");
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveStyleProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setSavedNotice(false);
    try {
      await onSaveProfile({
        styleGuide,
        tone,
        voiceRules,
        defaultDiffLevel,
        glossary,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Wand2 className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Zen Writing Studio — Prompts &amp; Style Memory
              </h2>
              <p className="text-[11px] text-zinc-500">
                Customize AI edit commands, style guides, diff granularity, and terminology consistency.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-zinc-800/80 flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("prompts")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 transition cursor-pointer ${
              tab === "prompts"
                ? "border-emerald-500 text-zinc-100 font-medium"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Prompts ({prompts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("style")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 transition cursor-pointer ${
              tab === "style"
                ? "border-emerald-500 text-zinc-100 font-medium"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Style Guide, Memory &amp; Glossary
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === "prompts" ? (
            <>
              {/* Create Custom Prompt */}
              <form
                onSubmit={handleAddPrompt}
                className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200">
                    New Custom AI Writing Prompt
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPinned}
                      onChange={(e) => setIsPinned(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    Pin to floating selection bar
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Prompt name (e.g. Simplify Jargon)"
                    className="sm:col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as WritingPromptItem["category"])
                    }
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="custom">Custom</option>
                    <option value="edit">Edit / Proofread</option>
                    <option value="tone">Tone</option>
                    <option value="structure">Structure</option>
                    <option value="translate">Translate</option>
                  </select>
                </div>

                {category === "translate" && (
                  <input
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    placeholder="Target language (e.g. Portuguese, Korean, Italian)"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                )}

                <textarea
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  rows={2}
                  placeholder="Instruction for the AI editor (e.g. Replace technical jargon with clear everyday language while keeping headings intact)..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 resize-none"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creating || !name.trim() || !instruction.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {creating ? "Saving..." : "Save Prompt"}
                  </button>
                </div>
              </form>

              {/* Prompt Catalog */}
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Workspace Prompt Library (Pinned prompts appear in the floating selection bar)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {prompts.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {p.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-400 uppercase">
                            {p.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed">
                          {p.instruction}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-zinc-800/60">
                        <button
                          type="button"
                          onClick={() => onUpdatePrompt(p.id, { isPinned: !p.isPinned })}
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md cursor-pointer ${
                            p.isPinned
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          <Pin className="w-3 h-3" />
                          {p.isPinned ? "Pinned" : "Pin"}
                        </button>
                        {!p.isBuiltin && (
                          <button
                            type="button"
                            onClick={() => onDeletePrompt(p.id)}
                            className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                            title="Delete custom prompt"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <form onSubmit={handleSaveStyleProfile} className="space-y-5">
              {/* Style Guide & Default Diff Level */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-200">
                    Workspace Style Guide
                  </label>
                  <select
                    value={styleGuide}
                    onChange={(e) =>
                      setStyleGuide(e.target.value as WritingProfileItem["styleGuide"])
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                  >
                    {STYLE_GUIDES.map((sg) => (
                      <option key={sg.id} value={sg.id}>
                        {sg.label} — {sg.desc}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-200">
                    Default Inline Diff Granularity
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["word", "sentence", "char"] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setDefaultDiffLevel(lvl)}
                        className={`py-2 rounded-lg border text-xs capitalize cursor-pointer transition ${
                          defaultDiffLevel === lvl
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-semibold"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Writing Voice Memory */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-200">
                  Persistent Writing Memory &amp; Voice Rules
                </label>
                <p className="text-[11px] text-zinc-500">
                  Automatically passed to AI rewrites so every edit matches your personal style.
                </p>
                <textarea
                  value={voiceRules}
                  onChange={(e) => setVoiceRules(e.target.value)}
                  rows={3}
                  placeholder="e.g. Prefer short punchy sentences. Never use buzzwords like 'synergy' or 'delve'. Keep active voice and Oxford commas."
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Terminology Glossary */}
              <div className="space-y-2.5">
                <div>
                  <div className="text-xs font-medium text-zinc-200">
                    Terminology Consistency Glossary
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Enforces canonical product names, brand terms, and spellings across all notes and AI rewrites.
                  </p>
                </div>

                {glossary.length > 0 && (
                  <div className="space-y-1.5">
                    {glossary.map((entry, idx) => (
                      <div
                        key={`${entry.term}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-emerald-300">{entry.term}</span>
                          {entry.avoid && (
                            <span className="text-zinc-400">
                              {" "}
                              ← avoid <span className="line-through text-rose-300/80">{entry.avoid}</span>
                            </span>
                          )}
                          {entry.note && (
                            <span className="text-zinc-500 ml-1.5">({entry.note})</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setGlossary((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    placeholder="Preferred term (e.g. CortexMD)"
                    className="sm:col-span-4 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    value={newAvoid}
                    onChange={(e) => setNewAvoid(e.target.value)}
                    placeholder="Avoid (comma-separated)"
                    className="sm:col-span-4 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="Optional note"
                    className="sm:col-span-3 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newTerm.trim()) return;
                      setGlossary((prev) => [
                        ...prev,
                        {
                          term: newTerm.trim(),
                          avoid: newAvoid.trim(),
                          note: newNote.trim() || undefined,
                        },
                      ]);
                      setNewTerm("");
                      setNewAvoid("");
                      setNewNote("");
                    }}
                    className="sm:col-span-1 inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-emerald-300 cursor-pointer"
                    title="Add glossary term"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-800">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <Check className="w-3.5 h-3.5" />
                    Writing profile saved
                  </span>
                )}
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                >
                  {savingProfile ? "Saving..." : "Save Style & Memory"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
