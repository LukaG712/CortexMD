"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Cloud,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Unlink,
  X,
} from "lucide-react";
import {
  GDriveFileItem,
  GDriveStatusItem,
  GDriveSyncLinkItem,
  NoteDetail,
  ZenTypographySettings,
} from "@/lib/types";

interface ZenDriveExportModalProps {
  open: boolean;
  initialTab?: "export" | "gdrive";
  workspaceSlug: string;
  activeNote: NoteDetail | null;
  draftContent: string;
  typography: ZenTypographySettings;
  theme: "carbon" | "white";
  csrfToken: string;
  noteGDriveLink: GDriveSyncLinkItem | null;
  onClose: () => void;
  onSyncCompleted: (result: {
    action: "push" | "pull" | "import" | "unlink";
    link?: GDriveSyncLinkItem | null;
    content?: string;
    noteId?: string;
  }) => void;
  onToast: (msg: string) => void;
}

export function ZenDriveExportModal({
  open,
  initialTab = "export",
  workspaceSlug,
  activeNote,
  draftContent,
  typography,
  theme,
  csrfToken,
  noteGDriveLink,
  onClose,
  onSyncCompleted,
  onToast,
}: ZenDriveExportModalProps) {
  const [tab, setTab] = useState<"export" | "gdrive">(initialTab);
  const [stripFrontmatter, setStripFrontmatter] = useState(true);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  // Google Drive state
  const [status, setStatus] = useState<GDriveStatusItem | null>(null);
  const [driveFiles, setDriveFiles] = useState<GDriveFileItem[]>([]);
  const [driveQuery, setDriveQuery] = useState("");
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [error, setError] = useState("");

  // Connection form
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [folderId, setFolderId] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  async function refreshDriveStatus() {
    try {
      const res = await fetch("/api/integrations/gdrive/config");
      if (res.ok) {
        const data = (await res.json()) as { status: GDriveStatusItem };
        setStatus(data.status);
        setFolderId(data.status.folderId || "");
      }
    } catch {
      // ignore
    }
  }

  async function fetchDriveFiles(q = driveQuery) {
    setLoadingFiles(true);
    setError("");
    try {
      const res = await fetch(
        `/api/integrations/gdrive/files?q=${encodeURIComponent(q)}`,
      );
      const data = (await res.json()) as { files?: GDriveFileItem[]; error?: string };
      if (!res.ok) {
        setError(data.error || "Could not list Google Drive files");
        return;
      }
      setDriveFiles(data.files || []);
    } catch {
      setError("Network error contacting Google Drive");
    } finally {
      setLoadingFiles(false);
    }
  }

  useEffect(() => {
    if (open && tab === "gdrive") {
      refreshDriveStatus();
    }
  }, [open, tab]);

  useEffect(() => {
    if (open && tab === "gdrive" && status?.connected) {
      fetchDriveFiles("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, status?.connected]);

  if (!open) return null;

  async function handleDownloadExport(format: "docx" | "html" | "md") {
    if (!activeNote) return;
    setExportBusy(format);
    setError("");
    try {
      const res = await fetch("/api/notes/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          noteId: activeNote.id,
          title: activeNote.title,
          markdown: draftContent,
          format,
          fontFamily: typography.fontFamily,
          theme,
          stripFrontmatter,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "Export failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName =
        activeNote.title.replace(/[^a-zA-Z0-9._ -]/g, "").trim().replace(/\s+/g, "-") ||
        "document";
      a.href = url;
      a.download = `${safeName}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(`Exported ${safeName}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportBusy(null);
    }
  }

  async function handlePrintPdf() {
    if (!activeNote) return;
    setExportBusy("pdf");
    setError("");
    try {
      const res = await fetch("/api/notes/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          noteId: activeNote.id,
          title: activeNote.title,
          markdown: draftContent,
          format: "html",
          fontFamily: typography.fontFamily,
          theme: "paper",
          stripFrontmatter,
        }),
      });
      if (!res.ok) throw new Error("Failed to render PDF print view");
      const html = await res.text();
      const win = window.open("", "_blank", "noopener,noreferrer");
      if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 250);
      } else {
        onToast("Allow pop-ups to open the print-to-PDF view");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF print failed");
    } finally {
      setExportBusy(null);
    }
  }

  async function handleSaveGDriveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setError("");
    try {
      const res = await fetch("/api/integrations/gdrive/config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          clientId: clientId.trim() || undefined,
          clientSecret: clientSecret.trim() || undefined,
          accessToken: accessToken.trim() || undefined,
          folderId: folderId.trim(),
        }),
      });
      const data = (await res.json()) as { status?: GDriveStatusItem; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save Google Drive config");
      if (data.status) setStatus(data.status);
      setClientSecret("");
      setAccessToken("");
      onToast("Google Drive configuration saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save config");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleStartOAuth() {
    setError("");
    try {
      const res = await fetch("/api/integrations/gdrive/auth");
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) {
        throw new Error(data.error || "Save Client ID and Secret first");
      }
      window.location.href = data.authUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not initiate OAuth");
    }
  }

  async function handleDisconnect() {
    await fetch("/api/integrations/gdrive/config", {
      method: "DELETE",
      headers: { "x-csrf-token": csrfToken },
    });
    setDriveFiles([]);
    await refreshDriveStatus();
    onToast("Disconnected Google Drive");
  }

  async function handleSyncAction(
    action: "push" | "pull" | "import" | "unlink",
    gdriveFileId?: string,
  ) {
    setSyncBusy(true);
    setError("");
    try {
      const res = await fetch("/api/integrations/gdrive/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          action,
          workspaceSlug,
          noteId: activeNote?.id,
          gdriveFileId,
        }),
      });
      const data = (await res.json()) as {
        link?: GDriveSyncLinkItem | null;
        content?: string;
        noteId?: string;
        title?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `Sync ${action} failed`);

      onSyncCompleted({
        action,
        link: action === "unlink" ? null : data.link,
        content: data.content,
        noteId: data.noteId,
      });

      if (action === "push") onToast("Pushed note to Google Docs");
      else if (action === "pull") onToast("Pulled latest edits from Google Docs");
      else if (action === "import") onToast(`Imported "${data.title || "Google Doc"}" into vault`);
      else if (action === "unlink") onToast("Unlinked Google Doc");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Publish, Export &amp; Google Docs Sync
              </h2>
              <p className="text-[11px] text-zinc-500">
                Export cleanly to Word, PDF, or HTML — or sync two-way with Google Drive.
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
        <div className="px-5 pt-2.5 border-b border-zinc-800/80 flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("export")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 cursor-pointer ${
              tab === "export"
                ? "border-emerald-500 text-zinc-100 font-medium"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Rich Export (DOCX / PDF / HTML)
          </button>
          <button
            type="button"
            onClick={() => setTab("gdrive")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 cursor-pointer ${
              tab === "gdrive"
                ? "border-emerald-500 text-zinc-100 font-medium"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            Google Docs / Drive Sync
            {status?.connected && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {tab === "export" ? (
            <>
              {!activeNote ? (
                <p className="text-xs text-zinc-400">
                  Open a document first to export it.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs">
                    <div className="truncate">
                      <span className="text-zinc-500">Document: </span>
                      <span className="font-medium text-zinc-100">{activeNote.title}</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={stripFrontmatter}
                        onChange={(e) => setStripFrontmatter(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      Strip YAML frontmatter
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={Boolean(exportBusy)}
                      onClick={() => handleDownloadExport("docx")}
                      className="framer-press text-left rounded-xl border border-zinc-800 bg-zinc-950/80 hover:border-emerald-500/50 p-4 space-y-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
                          <FileText className="w-4 h-4 text-blue-400" />
                          Word Document (.docx)
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">OOXML</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Preserves headings, bold/italic, lists, quotes, tables, and code blocks for Word &amp; Google Docs.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(exportBusy)}
                      onClick={handlePrintPdf}
                      className="framer-press text-left rounded-xl border border-zinc-800 bg-zinc-950/80 hover:border-emerald-500/50 p-4 space-y-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
                          <Printer className="w-4 h-4 text-emerald-400" />
                          Print / Save as PDF
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">Print CSS</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Opens a crisp editorial print preview with clean page breaks and your chosen typography.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(exportBusy)}
                      onClick={() => handleDownloadExport("html")}
                      className="framer-press text-left rounded-xl border border-zinc-800 bg-zinc-950/80 hover:border-emerald-500/50 p-4 space-y-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
                          <FileCode2 className="w-4 h-4 text-amber-400" />
                          Standalone HTML
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">.html</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Self-contained styled web page ready for publishing, newsletters, or archiving.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(exportBusy)}
                      onClick={() => handleDownloadExport("md")}
                      className="framer-press text-left rounded-xl border border-zinc-800 bg-zinc-950/80 hover:border-emerald-500/50 p-4 space-y-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-100">
                          <Download className="w-4 h-4 text-zinc-300" />
                          Clean Markdown
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">.md</span>
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Plain-text Markdown file with optional YAML frontmatter stripped for clean sharing.
                      </p>
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {/* Connection Status Banner */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        status?.connected ? "bg-emerald-400" : "bg-zinc-600"
                      }`}
                    />
                    {status?.connected ? "Google Drive Connected" : "Google Drive Not Connected"}
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    {status?.statusDetail || "Configure Google OAuth or an access token below."}
                  </p>
                </div>
                {status?.connected && (
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="px-2.5 py-1 rounded-lg border border-zinc-700 bg-zinc-900 hover:text-rose-400 text-zinc-300 text-[11px] cursor-pointer"
                  >
                    Disconnect
                  </button>
                )}
              </div>

              {/* Active Note Sync Controls */}
              {activeNote && status?.connected && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-zinc-100">
                        Current Document: {activeNote.title}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {noteGDriveLink
                          ? `Linked to "${noteGDriveLink.gdriveName}" · Last synced ${new Date(
                              noteGDriveLink.lastSyncedAt,
                            ).toLocaleString()}`
                          : "Not synced to Google Docs yet. Push to create a formatted Google Doc in your Drive."}
                      </div>
                    </div>
                    {noteGDriveLink && (
                      <a
                        href={noteGDriveLink.driveUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline shrink-0"
                      >
                        Open Doc <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={syncBusy}
                      onClick={() => handleSyncAction("push")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                    >
                      <ArrowUpFromLine className="w-3.5 h-3.5" />
                      {noteGDriveLink ? "Push Update to Google Docs" : "Create in Google Docs"}
                    </button>

                    {noteGDriveLink && (
                      <>
                        <button
                          type="button"
                          disabled={syncBusy}
                          onClick={() => handleSyncAction("pull")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs disabled:opacity-50 cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                          Pull Latest from Docs
                        </button>
                        <button
                          type="button"
                          disabled={syncBusy}
                          onClick={() => handleSyncAction("unlink")}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:text-rose-400 text-zinc-400 text-xs cursor-pointer"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          Unlink
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Browse & Import Google Docs */}
              {status?.connected && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-200">
                      Import Google Docs from Drive
                    </span>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        fetchDriveFiles(driveQuery);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <div className="relative">
                        <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-2" />
                        <input
                          value={driveQuery}
                          onChange={(e) => setDriveQuery(e.target.value)}
                          placeholder="Search Drive docs..."
                          className="pl-7 pr-2.5 py-1 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 w-44"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loadingFiles}
                        className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white cursor-pointer"
                        title="Refresh Google Drive files"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? "animate-spin" : ""}`} />
                      </button>
                    </form>
                  </div>

                  <div className="max-h-48 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/60 divide-y divide-zinc-800/70">
                    {driveFiles.length === 0 ? (
                      <div className="p-4 text-center text-xs text-zinc-500">
                        {loadingFiles
                          ? "Loading Google Docs..."
                          : "No Google Docs found matching your filter."}
                      </div>
                    ) : (
                      driveFiles.map((f) => (
                        <div
                          key={f.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-zinc-900/60"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-zinc-200 truncate">{f.name}</div>
                            <div className="text-[10px] text-zinc-500 font-mono">
                              {f.modifiedTime
                                ? `Modified ${new Date(f.modifiedTime).toLocaleDateString()}`
                                : f.mimeType}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={syncBusy}
                            onClick={() => handleSyncAction("import", f.id)}
                            className="shrink-0 px-2.5 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-[11px] font-medium cursor-pointer"
                          >
                            Import .md
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Setup Credentials (OAuth 2.0 or Direct Token) */}
              <form
                onSubmit={handleSaveGDriveConfig}
                className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-zinc-200">
                  Google Drive Connection Settings (Encrypted in local SQLite)
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Google OAuth Client ID (optional)"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder="Google OAuth Client Secret"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="Or paste Google Drive Access Token directly"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    placeholder="Target Drive Folder ID (optional)"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-zinc-500 font-mono">
                    OAuth Redirect: /api/integrations/gdrive/callback
                  </span>
                  <div className="flex items-center gap-2">
                    {status?.hasClientCredentials && (
                      <button
                        type="button"
                        onClick={handleStartOAuth}
                        className="px-3 py-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 text-xs font-medium cursor-pointer"
                      >
                        Connect via Google OAuth
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingConfig}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {savingConfig ? "Saving..." : "Save Credentials"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
