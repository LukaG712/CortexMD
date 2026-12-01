import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { buildGDriveOAuthUrl } from "@/lib/gdrive";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, { requireCsrf: false });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const state = crypto.randomBytes(16).toString("hex");
    const origin = req.nextUrl.origin;
    const authUrl = buildGDriveOAuthUrl(origin, state);
    const res = NextResponse.json({ authUrl });
    res.cookies.set("cortex_gdrive_oauth_state", state, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not build Google OAuth URL" },
      { status: 400 },
    );
  }
}
