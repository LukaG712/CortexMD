import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  buildCleanHtmlDocument,
  buildDocxBuffer,
  stripFrontmatterForPublish,
} from "@/lib/export-doc";

export const dynamic = "force-dynamic";

function safeFilename(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9._ -]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 80) || "document"
  );
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: {
    noteId?: string;
    title?: string;
    markdown?: string;
    format?: "docx" | "html" | "md";
    fontFamily?: string;
    theme?: "carbon" | "white" | "paper" | "obsidian" | "sepia";
    stripFrontmatter?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  let title = (body.title || "").trim();
  let markdown = typeof body.markdown === "string" ? body.markdown : "";

  if (!markdown && body.noteId) {
    const db = getDb();
    const note = db
      .prepare("SELECT title, body FROM notes WHERE id = ?")
      .get(body.noteId) as unknown as { title: string; body: string } | undefined;
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }
    title = title || note.title;
    markdown = note.body;
  }

  if (!markdown.trim()) {
    return NextResponse.json({ error: "No markdown content to export" }, { status: 400 });
  }

  const baseName = safeFilename(title || "CortexMD-Document");
  const format = body.format || "docx";

  if (format === "docx") {
    const buffer = buildDocxBuffer(markdown, title || baseName);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${baseName}.docx"`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (format === "html") {
    const html = buildCleanHtmlDocument(markdown, title || baseName, {
      fontFamily: body.fontFamily || "grotesk",
      theme: body.theme || "white",
      stripFrontmatter: body.stripFrontmatter !== false,
    });
    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}.html"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const outMd =
    body.stripFrontmatter !== false ? stripFrontmatterForPublish(markdown) : markdown;
  return new NextResponse(outMd, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${baseName}.md"`,
      "Cache-Control": "no-store",
    },
  });
}
