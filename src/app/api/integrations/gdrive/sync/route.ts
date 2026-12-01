import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, requireWorkspaceRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { broadcastEvent } from "@/lib/events";
import {
  getNoteGDriveLink,
  listWorkspaceGDriveLinks,
  pullDriveDocAsMarkdown,
  pushNoteToDriveDoc,
  unlinkNoteGDrive,
  upsertNoteGDriveLink,
} from "@/lib/gdrive";
import { indexSingleFile, resolveWorkspaceLinkTargets } from "@/lib/indexer";
import {
  computeSha256,
  normalizeRelPath,
  resolveVaultPath,
  writeMarkdownFile,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

interface WorkspaceRow {
  id: string;
  slug: string;
  root_path: string;
}

interface NoteRow {
  id: string;
  workspace_id: string;
  rel_path: string;
  title: string;
  body: string;
  sha256: string;
}

function getWorkspace(slug?: string | null): WorkspaceRow | undefined {
  const db = getDb();
  if (slug) {
    return db
      .prepare("SELECT id, slug, root_path FROM workspaces WHERE slug = ?")
      .get(slug) as WorkspaceRow | undefined;
  }
  return db
    .prepare("SELECT id, slug, root_path FROM workspaces ORDER BY created_at ASC LIMIT 1")
    .get() as WorkspaceRow | undefined;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[<>:"|?*\x00-\x1f]/g, "")
    .replace(/[\\/]/g, "-")
    .trim();
  return cleaned || `Google-Doc-${Date.now().toString(36)}`;
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, { requireCsrf: false });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const ws = getWorkspace(req.nextUrl.searchParams.get("workspaceSlug"));
  if (!ws) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  const noteId = req.nextUrl.searchParams.get("noteId");
  if (noteId) {
    return NextResponse.json({ link: getNoteGDriveLink(noteId) });
  }

  return NextResponse.json({ links: listWorkspaceGDriveLinks(ws.id) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    action?: "push" | "pull" | "import" | "unlink" | "link";
    workspaceSlug?: string;
    noteId?: string;
    gdriveFileId?: string;
    gdriveName?: string;
    driveUrl?: string;
    folder?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const ws = getWorkspace(body.workspaceSlug);
  if (!ws) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  const roleCheck = requireWorkspaceRole(auth.session, ws.id, "editor");
  if ("error" in roleCheck) {
    return NextResponse.json({ error: roleCheck.error }, { status: roleCheck.status });
  }

  const db = getDb();
  const action = body.action || "push";

  if (action === "unlink") {
    if (!body.noteId) {
      return NextResponse.json({ error: "noteId is required" }, { status: 400 });
    }
    unlinkNoteGDrive(body.noteId);
    return NextResponse.json({ ok: true });
  }

  if (action === "link") {
    if (!body.noteId || !body.gdriveFileId) {
      return NextResponse.json({ error: "noteId and gdriveFileId are required" }, { status: 400 });
    }
    const note = db
      .prepare("SELECT id, title, sha256 FROM notes WHERE id = ? AND workspace_id = ?")
      .get(body.noteId, ws.id) as unknown as { id: string; title: string; sha256: string } | undefined;
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }
    const link = upsertNoteGDriveLink({
      noteId: note.id,
      workspaceId: ws.id,
      gdriveFileId: body.gdriveFileId,
      gdriveName: body.gdriveName || note.title,
      driveUrl:
        body.driveUrl ||
        `https://docs.google.com/document/d/${encodeURIComponent(body.gdriveFileId)}/edit`,
      lastSyncedSha256: note.sha256,
    });
    return NextResponse.json({ link });
  }

  if (action === "push") {
    if (!body.noteId) {
      return NextResponse.json({ error: "noteId is required" }, { status: 400 });
    }
    const note = db
      .prepare("SELECT id, workspace_id, rel_path, title, body, sha256 FROM notes WHERE id = ? AND workspace_id = ?")
      .get(body.noteId, ws.id) as NoteRow | undefined;
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const existingLink = getNoteGDriveLink(note.id);
    try {
      const pushed = await pushNoteToDriveDoc({
        title: note.title,
        markdown: note.body,
        existingFileId: body.gdriveFileId || existingLink?.gdriveFileId || null,
      });

      const link = upsertNoteGDriveLink({
        noteId: note.id,
        workspaceId: ws.id,
        gdriveFileId: pushed.id,
        gdriveName: pushed.name,
        driveUrl: pushed.webViewLink,
        lastSyncedSha256: note.sha256,
        remoteModifiedTime: pushed.modifiedTime,
      });

      return NextResponse.json({ link, pushed });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to push to Google Docs" },
        { status: 400 },
      );
    }
  }

  if (action === "pull") {
    if (!body.noteId) {
      return NextResponse.json({ error: "noteId is required" }, { status: 400 });
    }
    const note = db
      .prepare("SELECT id, workspace_id, rel_path, title, body, sha256 FROM notes WHERE id = ? AND workspace_id = ?")
      .get(body.noteId, ws.id) as NoteRow | undefined;
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const existingLink = getNoteGDriveLink(note.id);
    const fileId = body.gdriveFileId || existingLink?.gdriveFileId;
    if (!fileId) {
      return NextResponse.json(
        { error: "Note is not linked to a Google Doc yet" },
        { status: 400 },
      );
    }

    try {
      const pulled = await pullDriveDocAsMarkdown(fileId);
      // Preserve existing YAML frontmatter if the local note has it
      const fmMatch = /^---\r?\n[\s\S]*?\r?\n---\r?\n+/.exec(note.body);
      const nextContent = fmMatch
        ? `${fmMatch[0]}${pulled.markdown}\n`
        : `${pulled.markdown}\n`;

      writeMarkdownFile(ws.root_path, note.rel_path, nextContent);
      indexSingleFile(ws.id, note.rel_path, { force: true });
      resolveWorkspaceLinkTargets(ws.id);

      const newSha = computeSha256(nextContent);
      const link = upsertNoteGDriveLink({
        noteId: note.id,
        workspaceId: ws.id,
        gdriveFileId: pulled.id,
        gdriveName: pulled.name,
        driveUrl: pulled.webViewLink,
        lastSyncedSha256: newSha,
        remoteModifiedTime: pulled.modifiedTime,
      });

      broadcastEvent({
        type: "note:updated",
        workspaceSlug: ws.slug,
        relPath: note.rel_path,
        noteId: note.id,
      });

      return NextResponse.json({
        link,
        content: nextContent,
        sha256: newSha,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to pull from Google Docs" },
        { status: 400 },
      );
    }
  }

  if (action === "import") {
    if (!body.gdriveFileId) {
      return NextResponse.json({ error: "gdriveFileId is required" }, { status: 400 });
    }
    try {
      const pulled = await pullDriveDocAsMarkdown(body.gdriveFileId);
      const folder = (body.folder ?? "Inbox").trim().replace(/^\/+|\/+$/g, "");
      const fileName = `${sanitizeFilename(pulled.name)}.md`;
      let relPath = normalizeRelPath(folder ? `${folder}/${fileName}` : fileName);
      const targetFull = resolveVaultPath(ws.root_path, relPath);
      if (fs.existsSync(targetFull)) {
        const parsed = path.posix.parse(relPath);
        relPath = normalizeRelPath(
          `${parsed.dir ? `${parsed.dir}/` : ""}${parsed.name}-${Date.now().toString(36).slice(-4)}.md`,
        );
      }

      const dateStr = new Date().toISOString().slice(0, 10);
      const content = `---\ntype: note\ncreated: ${dateStr}\nsource: google-docs\ngdrive_id: "${pulled.id}"\ntags: [google-docs]\n---\n\n# ${pulled.name}\n\n${pulled.markdown}\n`;

      writeMarkdownFile(ws.root_path, relPath, content);
      const noteId = indexSingleFile(ws.id, relPath, { force: true });
      resolveWorkspaceLinkTargets(ws.id);

      const newSha = computeSha256(content);
      const link = noteId
        ? upsertNoteGDriveLink({
            noteId,
            workspaceId: ws.id,
            gdriveFileId: pulled.id,
            gdriveName: pulled.name,
            driveUrl: pulled.webViewLink,
            lastSyncedSha256: newSha,
            remoteModifiedTime: pulled.modifiedTime,
          })
        : null;

      broadcastEvent({
        type: "note:created",
        workspaceSlug: ws.slug,
        relPath,
        noteId: noteId || undefined,
      });

      return NextResponse.json(
        {
          noteId,
          relPath,
          title: pulled.name,
          link,
        },
        { status: 201 },
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to import Google Doc" },
        { status: 400 },
      );
    }
  }

  return NextResponse.json({ error: "Unsupported sync action" }, { status: 400 });
}
