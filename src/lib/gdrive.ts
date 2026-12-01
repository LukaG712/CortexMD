import crypto from "node:crypto";
import { decryptSecret, encryptSecret } from "./auth";
import { getDb } from "./db";
import { buildCleanHtmlDocument, htmlToMarkdown } from "./export-doc";
import { GDriveFileItem, GDriveStatusItem, GDriveSyncLinkItem } from "./types";

const PROVIDER_ID = "google-drive";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GDRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

interface StoredGDriveSecret {
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  accountEmail?: string;
}

function readStoredConfig(): {
  authMode: "none" | "oauth" | "token";
  folderId: string;
  secret: StoredGDriveSecret;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT auth_mode, encrypted_secret, endpoint_url FROM provider_configs WHERE provider_id = ?")
    .get(PROVIDER_ID) as unknown as
    | { auth_mode: string; encrypted_secret: string; endpoint_url: string }
    | undefined;

  const envClientId = process.env.GOOGLE_CLIENT_ID || "";
  const envClientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
  const envAccessToken = process.env.GOOGLE_DRIVE_ACCESS_TOKEN || "";

  let secret: StoredGDriveSecret = {};
  if (row?.encrypted_secret) {
    try {
      const raw = decryptSecret(row.encrypted_secret);
      if (raw) secret = JSON.parse(raw) as StoredGDriveSecret;
    } catch {
      secret = {};
    }
  }

  if (!secret.clientId && envClientId) secret.clientId = envClientId;
  if (!secret.clientSecret && envClientSecret) secret.clientSecret = envClientSecret;
  if (!secret.accessToken && envAccessToken) secret.accessToken = envAccessToken;

  const modeRaw = row?.auth_mode || (secret.accessToken ? "token" : "none");
  const authMode: "none" | "oauth" | "token" =
    modeRaw === "oauth" || modeRaw === "token" ? modeRaw : "none";

  return {
    authMode,
    folderId: row?.endpoint_url || "",
    secret,
  };
}

function persistConfig(
  authMode: "none" | "oauth" | "token",
  folderId: string,
  secret: StoredGDriveSecret,
): void {
  const db = getDb();
  const encrypted = encryptSecret(JSON.stringify(secret));
  const enabled = secret.accessToken || secret.refreshToken ? 1 : 0;
  db.prepare(
    `INSERT INTO provider_configs (provider_id, enabled, auth_mode, encrypted_secret, endpoint_url, model_name, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider_id) DO UPDATE SET
       enabled = excluded.enabled,
       auth_mode = excluded.auth_mode,
       encrypted_secret = excluded.encrypted_secret,
       endpoint_url = excluded.endpoint_url,
       model_name = excluded.model_name,
       updated_at = excluded.updated_at`,
  ).run(
    PROVIDER_ID,
    enabled,
    authMode,
    encrypted,
    folderId.trim(),
    secret.accountEmail || "",
    Date.now(),
  );
}

export function getGDriveStatus(): GDriveStatusItem {
  const { authMode, folderId, secret } = readStoredConfig();
  const connected = Boolean(secret.accessToken || secret.refreshToken);
  const hasClientCredentials = Boolean(secret.clientId && secret.clientSecret);

  let statusDetail = "Not connected. Configure Google OAuth or paste an access token to sync Google Docs.";
  if (connected) {
    statusDetail =
      authMode === "oauth"
        ? `Connected via Google OAuth${secret.accountEmail ? ` (${secret.accountEmail})` : ""}.`
        : "Connected via direct Google Drive access token.";
  } else if (hasClientCredentials) {
    statusDetail = "OAuth Client ID configured — click Connect Google Drive to authorize.";
  }

  return {
    connected,
    authMode: connected ? (authMode === "none" ? "token" : authMode) : "none",
    hasClientCredentials,
    accountEmail: secret.accountEmail || "",
    folderId,
    statusDetail,
  };
}

export function saveGDriveConfig(input: {
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  folderId?: string;
  accountEmail?: string;
}): GDriveStatusItem {
  const current = readStoredConfig();
  const nextSecret: StoredGDriveSecret = { ...current.secret };

  if (input.clientId !== undefined) nextSecret.clientId = input.clientId.trim();
  if (input.clientSecret !== undefined && input.clientSecret.trim()) {
    nextSecret.clientSecret = input.clientSecret.trim();
  }
  if (input.accessToken !== undefined && input.accessToken.trim()) {
    nextSecret.accessToken = input.accessToken.trim();
    nextSecret.expiresAt = Date.now() + 55 * 60 * 1000;
  }
  if (input.accountEmail !== undefined) {
    nextSecret.accountEmail = input.accountEmail.trim();
  }

  const nextFolder = input.folderId !== undefined ? input.folderId.trim() : current.folderId;
  const nextMode: "none" | "oauth" | "token" = nextSecret.refreshToken
    ? "oauth"
    : nextSecret.accessToken
      ? "token"
      : "none";

  persistConfig(nextMode, nextFolder, nextSecret);
  return getGDriveStatus();
}

export function disconnectGDrive(): void {
  const db = getDb();
  db.prepare("DELETE FROM provider_configs WHERE provider_id = ?").run(PROVIDER_ID);
}

export function buildGDriveOAuthUrl(origin: string, state: string): string {
  const { secret } = readStoredConfig();
  if (!secret.clientId || !secret.clientSecret) {
    throw new Error(
      "Google OAuth Client ID and Client Secret must be saved before starting OAuth flow.",
    );
  }
  const redirectUri = `${origin.replace(/\/+$/, "")}/api/integrations/gdrive/callback`;
  const params = new URLSearchParams({
    client_id: secret.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GDRIVE_SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${GOOGLE_OAUTH_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGDriveOAuthCode(
  code: string,
  origin: string,
): Promise<GDriveStatusItem> {
  const { folderId, secret } = readStoredConfig();
  if (!secret.clientId || !secret.clientSecret) {
    throw new Error("Missing Google OAuth Client ID / Client Secret");
  }

  const redirectUri = `${origin.replace(/\/+$/, "")}/api/integrations/gdrive/callback`;
  const res = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: secret.clientId,
      client_secret: secret.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Google OAuth token exchange failed");
  }

  let accountEmail = secret.accountEmail || "";
  try {
    const infoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as { email?: string };
      if (info.email) accountEmail = info.email;
    }
  } catch {
    // optional email lookup
  }

  persistConfig("oauth", folderId, {
    ...secret,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || secret.refreshToken,
    expiresAt: Date.now() + Math.max(300, (data.expires_in || 3600) - 120) * 1000,
    accountEmail,
  });

  return getGDriveStatus();
}

async function getValidAccessToken(): Promise<string> {
  const { authMode, folderId, secret } = readStoredConfig();
  if (!secret.accessToken && !secret.refreshToken) {
    throw new Error("Google Drive is not connected.");
  }

  // Refresh if OAuth token is expired or near expiry
  if (
    secret.refreshToken &&
    secret.clientId &&
    secret.clientSecret &&
    (!secret.accessToken || (secret.expiresAt && Date.now() > secret.expiresAt))
  ) {
    const res = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: secret.clientId,
        client_secret: secret.clientSecret,
        refresh_token: secret.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || "Failed to refresh Google Drive token");
    }
    const updated: StoredGDriveSecret = {
      ...secret,
      accessToken: data.access_token,
      expiresAt: Date.now() + Math.max(300, (data.expires_in || 3600) - 120) * 1000,
    };
    persistConfig(authMode === "none" ? "oauth" : authMode, folderId, updated);
    return data.access_token;
  }

  if (!secret.accessToken) {
    throw new Error("Google Drive access token is missing.");
  }
  return secret.accessToken;
}

export async function listDriveDocs(query = ""): Promise<GDriveFileItem[]> {
  const token = await getValidAccessToken();
  const { folderId } = readStoredConfig();

  const clauses = [
    "trashed = false",
    "(mimeType = 'application/vnd.google-apps.document' or mimeType = 'text/markdown' or mimeType = 'text/plain')",
  ];
  if (folderId) {
    clauses.push(`'${folderId.replace(/'/g, "\\'")}' in parents`);
  }
  if (query.trim()) {
    clauses.push(`name contains '${query.trim().replace(/'/g, "\\'")}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    pageSize: "25",
    orderBy: "modifiedTime desc",
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
  });

  const res = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    files?: GDriveFileItem[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Drive list failed (${res.status})`);
  }
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime || "",
    webViewLink:
      f.webViewLink || `https://docs.google.com/document/d/${encodeURIComponent(f.id)}/edit`,
  }));
}

export async function pullDriveDocAsMarkdown(fileId: string): Promise<{
  id: string;
  name: string;
  markdown: string;
  modifiedTime: string;
  webViewLink: string;
}> {
  const token = await getValidAccessToken();
  const metaRes = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,modifiedTime,webViewLink`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const meta = (await metaRes.json()) as GDriveFileItem & { error?: { message?: string } };
  if (!metaRes.ok || !meta.id) {
    throw new Error(meta.error?.message || "Failed to fetch Google Doc metadata");
  }

  let markdown = "";
  if (meta.mimeType === "application/vnd.google-apps.document") {
    const expRes = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/export?mimeType=text/html`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!expRes.ok) {
      throw new Error(`Failed to export Google Doc HTML (${expRes.status})`);
    }
    const html = await expRes.text();
    markdown = htmlToMarkdown(html);
  } else {
    const dlRes = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!dlRes.ok) {
      throw new Error(`Failed to download Drive file (${dlRes.status})`);
    }
    markdown = await dlRes.text();
  }

  return {
    id: meta.id,
    name: meta.name,
    markdown,
    modifiedTime: meta.modifiedTime || "",
    webViewLink:
      meta.webViewLink || `https://docs.google.com/document/d/${encodeURIComponent(meta.id)}/edit`,
  };
}

export async function pushNoteToDriveDoc(input: {
  title: string;
  markdown: string;
  existingFileId?: string | null;
}): Promise<{
  id: string;
  name: string;
  modifiedTime: string;
  webViewLink: string;
}> {
  const token = await getValidAccessToken();
  const { folderId } = readStoredConfig();
  const html = buildCleanHtmlDocument(input.markdown, input.title, {
    forGoogleDocs: true,
    stripFrontmatter: true,
  });

  const boundary = `cortexmd_${crypto.randomBytes(10).toString("hex")}`;
  const metadata: Record<string, unknown> = {
    name: input.title,
    mimeType: "application/vnd.google-apps.document",
  };
  if (!input.existingFileId && folderId) {
    metadata.parents = [folderId];
  }

  const multipartBody = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "",
    html,
    `--${boundary}--`,
  ].join("\r\n");

  const url = input.existingFileId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(input.existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime,webViewLink`;

  const res = await fetch(url, {
    method: input.existingFileId ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  const data = (await res.json()) as {
    id?: string;
    name?: string;
    modifiedTime?: string;
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || `Google Docs upload failed (${res.status})`);
  }

  return {
    id: data.id,
    name: data.name || input.title,
    modifiedTime: data.modifiedTime || "",
    webViewLink:
      data.webViewLink || `https://docs.google.com/document/d/${encodeURIComponent(data.id)}/edit`,
  };
}

export function getNoteGDriveLink(noteId: string): GDriveSyncLinkItem | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM gdrive_sync_links WHERE note_id = ?")
    .get(noteId) as unknown as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    noteId: String(row.note_id),
    workspaceId: String(row.workspace_id),
    gdriveFileId: String(row.gdrive_file_id),
    gdriveName: String(row.gdrive_name || ""),
    driveUrl: String(row.drive_url || ""),
    lastSyncedSha256: String(row.last_synced_sha256 || ""),
    lastSyncedAt: Number(row.last_synced_at || 0),
    remoteModifiedTime: String(row.remote_modified_time || ""),
  };
}

export function listWorkspaceGDriveLinks(workspaceId: string): GDriveSyncLinkItem[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM gdrive_sync_links WHERE workspace_id = ? ORDER BY last_synced_at DESC")
    .all(workspaceId) as unknown as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    noteId: String(row.note_id),
    workspaceId: String(row.workspace_id),
    gdriveFileId: String(row.gdrive_file_id),
    gdriveName: String(row.gdrive_name || ""),
    driveUrl: String(row.drive_url || ""),
    lastSyncedSha256: String(row.last_synced_sha256 || ""),
    lastSyncedAt: Number(row.last_synced_at || 0),
    remoteModifiedTime: String(row.remote_modified_time || ""),
  }));
}

export function upsertNoteGDriveLink(input: {
  noteId: string;
  workspaceId: string;
  gdriveFileId: string;
  gdriveName: string;
  driveUrl: string;
  lastSyncedSha256: string;
  remoteModifiedTime?: string;
}): GDriveSyncLinkItem {
  const db = getDb();
  const now = Date.now();
  db.prepare(
    `INSERT INTO gdrive_sync_links
      (note_id, workspace_id, gdrive_file_id, gdrive_name, drive_url, last_synced_sha256, last_synced_at, remote_modified_time)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(note_id) DO UPDATE SET
       gdrive_file_id = excluded.gdrive_file_id,
       gdrive_name = excluded.gdrive_name,
       drive_url = excluded.drive_url,
       last_synced_sha256 = excluded.last_synced_sha256,
       last_synced_at = excluded.last_synced_at,
       remote_modified_time = excluded.remote_modified_time`,
  ).run(
    input.noteId,
    input.workspaceId,
    input.gdriveFileId,
    input.gdriveName,
    input.driveUrl,
    input.lastSyncedSha256,
    now,
    input.remoteModifiedTime || "",
  );
  return getNoteGDriveLink(input.noteId)!;
}

export function unlinkNoteGDrive(noteId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM gdrive_sync_links WHERE note_id = ?").run(noteId);
}
