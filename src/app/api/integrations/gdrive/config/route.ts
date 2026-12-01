import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { disconnectGDrive, getGDriveStatus, saveGDriveConfig } from "@/lib/gdrive";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, { requireCsrf: false });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({ status: getGDriveStatus() });
}

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    clientId?: string;
    clientSecret?: string;
    accessToken?: string;
    folderId?: string;
    accountEmail?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const status = saveGDriveConfig({
    clientId: body.clientId,
    clientSecret: body.clientSecret,
    accessToken: body.accessToken,
    folderId: body.folderId,
    accountEmail: body.accountEmail,
  });

  return NextResponse.json({ status });
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  disconnectGDrive();
  return NextResponse.json({ status: getGDriveStatus() });
}
