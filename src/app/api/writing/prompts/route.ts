import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { WritingPromptItem } from "@/lib/types";
import {
  createWritingPrompt,
  deleteWritingPrompt,
  listWritingPrompts,
  updateWritingPrompt,
} from "@/lib/writing";

export const dynamic = "force-dynamic";

function resolveWorkspaceId(workspaceSlug?: string | null): string | null {
  const db = getDb();
  const ws = workspaceSlug
    ? (db
        .prepare("SELECT id FROM workspaces WHERE slug = ?")
        .get(workspaceSlug) as unknown as { id: string } | undefined)
    : (db
        .prepare("SELECT id FROM workspaces ORDER BY created_at ASC LIMIT 1")
        .get() as unknown as { id: string } | undefined);
  return ws?.id || null;
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, { requireCsrf: false });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const wsId = resolveWorkspaceId(req.nextUrl.searchParams.get("workspaceSlug"));
  if (!wsId) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }
  return NextResponse.json({ prompts: listWritingPrompts(wsId) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    workspaceSlug?: string;
    name?: string;
    category?: WritingPromptItem["category"];
    instruction?: string;
    targetLanguage?: string;
    isPinned?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const wsId = resolveWorkspaceId(body.workspaceSlug);
  if (!wsId) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  try {
    const prompt = createWritingPrompt(wsId, {
      name: body.name || "",
      category: body.category,
      instruction: body.instruction || "",
      targetLanguage: body.targetLanguage,
      isPinned: body.isPinned,
    });
    return NextResponse.json({ prompt }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not create prompt" },
      { status: 400 },
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    workspaceSlug?: string;
    id?: string;
    name?: string;
    category?: WritingPromptItem["category"];
    instruction?: string;
    targetLanguage?: string;
    isPinned?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const wsId = resolveWorkspaceId(body.workspaceSlug);
  if (!wsId || !body.id) {
    return NextResponse.json({ error: "Workspace and prompt id are required" }, { status: 400 });
  }

  try {
    const updated = updateWritingPrompt(wsId, body.id, {
      name: body.name,
      category: body.category,
      instruction: body.instruction,
      targetLanguage: body.targetLanguage,
      isPinned: body.isPinned,
    });
    if (!updated) {
      return NextResponse.json({ error: "Prompt not found" }, { status: 404 });
    }
    return NextResponse.json({ prompt: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not update prompt" },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const wsId = resolveWorkspaceId(req.nextUrl.searchParams.get("workspaceSlug"));
  const id = req.nextUrl.searchParams.get("id");
  if (!wsId || !id) {
    return NextResponse.json({ error: "workspaceSlug and id are required" }, { status: 400 });
  }

  const deleted = deleteWritingPrompt(wsId, id);
  if (!deleted) {
    return NextResponse.json({ error: "Prompt not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
