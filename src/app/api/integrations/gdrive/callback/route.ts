import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { exchangeGDriveOAuthCode } from "@/lib/gdrive";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, { requireCsrf: false });
  if ("error" in auth) {
    return NextResponse.redirect(new URL("/?gdrive=unauthorized", req.nextUrl.origin));
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expectedState = req.cookies.get("cortex_gdrive_oauth_state")?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/?gdrive=state_error", req.nextUrl.origin));
  }

  try {
    await exchangeGDriveOAuthCode(code, req.nextUrl.origin);
    const res = NextResponse.redirect(new URL("/?gdrive=connected", req.nextUrl.origin));
    res.cookies.delete("cortex_gdrive_oauth_state");
    return res;
  } catch {
    return NextResponse.redirect(new URL("/?gdrive=error", req.nextUrl.origin));
  }
}
