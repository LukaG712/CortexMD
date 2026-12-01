import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { DiffGranularity, WritingGlossaryEntry, WritingProfileItem } from "@/lib/types";
import { getWritingProfile, saveWritingProfile } from "@/lib/writing";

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
  return NextResponse.json({ profile: getWritingProfile(wsId) });
}

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    workspaceSlug?: string;
    styleGuide?: WritingProfileItem["styleGuide"];
    tone?: string;
    voiceRules?: string;
    glossary?: WritingGlossaryEntry[];
    defaultDiffLevel?: DiffGranularity;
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

  const profile = saveWritingProfile(wsId, {
    styleGuide: body.styleGuide,
    tone: body.tone,
    voiceRules: body.voiceRules,
    glossary: body.glossary,
    defaultDiffLevel: body.defaultDiffLevel,
  });

  return NextResponse.json({ profile });
}
