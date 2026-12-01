import { marked } from "marked";
import { getZenFontOption } from "./fonts";

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Remove leading YAML frontmatter block for clean document publishing / export. */
export function stripFrontmatterForPublish(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const fm = /^---\n[\s\S]*?\n---\n?/.exec(normalized);
  return fm ? normalized.slice(fm[0].length).replace(/^\n+/, "") : normalized;
}

/**
 * Build a standalone, print-ready HTML5 document with calm editorial typography
 * (used for HTML export, print-to-PDF, and Google Docs rich HTML upload).
 */
export function buildCleanHtmlDocument(
  markdown: string,
  title: string,
  options: {
    fontFamily?: string;
    theme?: "carbon" | "white" | "paper" | "obsidian" | "sepia";
    stripFrontmatter?: boolean;
    forGoogleDocs?: boolean;
  } = {},
): string {
  const source =
    options.stripFrontmatter !== false
      ? stripFrontmatterForPublish(markdown)
      : markdown;

  // Convert [[WikiLinks]] into clean readable text for external exports
  const cleanedMd = source
    .replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target);

  const bodyHtml = marked.parse(cleanedMd, { async: false, gfm: true, breaks: false }) as string;

  if (options.forGoogleDocs) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Georgia, serif; font-size: 11pt; line-height: 1.6; color: #111111; }
    h1 { font-size: 22pt; margin-bottom: 10pt; }
    h2 { font-size: 16pt; margin-top: 16pt; margin-bottom: 6pt; }
    h3 { font-size: 13pt; margin-top: 12pt; margin-bottom: 4pt; }
    blockquote { border-left: 2pt solid #737373; padding-left: 10pt; color: #525252; font-style: italic; }
    pre, code { font-family: "Courier New", monospace; background: #f4f4f5; }
    table { border-collapse: collapse; width: 100%; margin: 10pt 0; }
    th, td { border: 1px solid #d4d4d4; padding: 6pt 8pt; text-align: left; }
    th { background: #f4f4f5; font-weight: bold; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
  }

  const fontCss = getZenFontOption(options.fontFamily).exportCss;

  const isDark = options.theme === "carbon" || options.theme === "obsidian";
  const bg = isDark ? "#0a0a0a" : "#ffffff";
  const fg = isDark ? "#f5f5f5" : "#111111";
  const muted = isDark ? "#a3a3a3" : "#525252";
  const border = isDark ? "#262626" : "#e5e5e5";
  const codeBg = isDark ? "#171717" : "#f4f4f5";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: ${isDark ? "dark" : "light"}; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 48px 24px 80px;
      background: ${bg};
      color: ${fg};
      font-family: ${fontCss};
      font-size: 17px;
      line-height: 1.75;
      -webkit-font-smoothing: antialiased;
    }
    article {
      max-width: 720px;
      margin: 0 auto;
    }
    h1, h2, h3, h4 {
      letter-spacing: -0.02em;
      line-height: 1.28;
      margin-top: 1.8em;
      margin-bottom: 0.6em;
    }
    h1 { font-size: 2.1rem; margin-top: 0; padding-bottom: 0.4em; border-bottom: 1px solid ${border}; }
    h2 { font-size: 1.45rem; }
    h3 { font-size: 1.15rem; }
    p { margin: 0 0 1.05em; }
    a { color: #0d6e52; text-decoration: underline; text-underline-offset: 3px; }
    blockquote {
      margin: 1.2em 0;
      padding: 0.4em 1.1em;
      border-left: 3px solid #0d6e52;
      color: ${muted};
      font-style: italic;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.88em;
      background: ${codeBg};
      padding: 0.14em 0.36em;
      border-radius: 4px;
    }
    pre {
      background: ${codeBg};
      border: 1px solid ${border};
      padding: 14px 16px;
      border-radius: 8px;
      overflow-x: auto;
    }
    pre code { background: transparent; padding: 0; }
    table { width: 100%; border-collapse: collapse; margin: 1.4em 0; font-size: 0.94em; }
    th, td { border: 1px solid ${border}; padding: 8px 12px; text-align: left; }
    th { background: ${codeBg}; font-weight: 600; }
    hr { border: 0; border-top: 1px solid ${border}; margin: 2em 0; }
    ul, ol { padding-left: 1.5em; margin: 0 0 1.1em; }
    li { margin-bottom: 0.35em; }
    @media print {
      body { background: #ffffff !important; color: #111111 !important; padding: 0; font-size: 11.5pt; }
      article { max-width: none; }
      pre, blockquote, table { page-break-inside: avoid; }
      h1, h2, h3 { page-break-after: avoid; }
    }
  </style>
</head>
<body>
  <article>
    ${bodyHtml}
  </article>
</body>
</html>`;
}

// =========================================================================
// Zero-Dependency Valid OOXML (.docx) ZIP Archive Builder
// =========================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const dataBuf = entry.data;
    const crc = crc32(dataBuf);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // general purpose bit flag
    localHeader.writeUInt16LE(0, 8); // compression method: 0 (store)
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18); // compressed size
    localHeader.writeUInt32LE(dataBuf.length, 22); // uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, dataBuf);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0, 8); // flags
    centralHeader.writeUInt16LE(0, 10); // compression: store
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0, 14); // mod date
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal file attrs
    centralHeader.writeUInt32LE(0, 38); // external file attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central dir signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function renderInlineRunsXml(text: string): string {
  // Parse inline **bold**, *italic*, `code`, and [[WikiLinks]]
  const normalized = text
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts = normalized.split(tokenRe);
  let xml = "";

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      xml += `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(part.slice(2, -2))}</w:t></w:r>`;
    } else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      xml += `<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${escapeXml(part.slice(1, -1))}</w:t></w:r>`;
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      xml += `<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:shd w:val="clear" w:fill="EFECE6"/></w:rPr><w:t xml:space="preserve">${escapeXml(part.slice(1, -1))}</w:t></w:r>`;
    } else {
      xml += `<w:r><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
    }
  }
  return xml || `<w:r><w:t></w:t></w:r>`;
}

function markdownToWordBodyXml(markdown: string): string {
  const clean = stripFrontmatterForPublish(markdown);
  const lines = clean.split("\n");
  const blocks: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line.trim())) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const codeText = codeLines.join("\n");
      blocks.push(
        `<w:p><w:pPr><w:shd w:val="clear" w:fill="F3F2EE"/><w:ind w:left="240" w:right="240"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(codeText)}</w:t></w:r></w:p>`,
      );
      continue;
    }

    // Markdown table
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\|\s*[-:]+/.test(lines[i + 1].trim())
    ) {
      const tableRows: string[][] = [];
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      tableRows.push(parseRow(line));
      i += 2; // skip separator
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableRows.push(parseRow(lines[i]));
        i++;
      }

      const rowsXml = tableRows
        .map((cells, rowIdx) => {
          const cellsXml = cells
            .map(
              (cell) =>
                `<w:tc><w:tcPr>${
                  rowIdx === 0 ? '<w:shd w:val="clear" w:fill="EFECE6"/>' : ""
                }</w:tcPr><w:p>${renderInlineRunsXml(
                  rowIdx === 0 ? `**${cell}**` : cell,
                )}</w:p></w:tc>`,
            )
            .join("");
          return `<w:tr>${cellsXml}</w:tr>`;
        })
        .join("");

      blocks.push(
        `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D6D3CD"/><w:bottom w:val="single" w:sz="4" w:color="D6D3CD"/><w:left w:val="single" w:sz="4" w:color="D6D3CD"/><w:right w:val="single" w:sz="4" w:color="D6D3CD"/><w:insideH w:val="single" w:sz="4" w:color="D6D3CD"/><w:insideV w:val="single" w:sz="4" w:color="D6D3CD"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`,
      );
      continue;
    }

    // Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line.trim());
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      blocks.push(
        `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>${renderInlineRunsXml(text)}</w:p>`,
      );
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line.trim())) {
      const quoteText = line.trim().replace(/^>\s?/, "");
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="480"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="0D6E52"/></w:pBdr></w:pPr><w:r><w:rPr><w:i/><w:color w:val="57534A"/></w:rPr><w:t xml:space="preserve">${escapeXml(quoteText)}</w:t></w:r></w:p>`,
      );
      i++;
      continue;
    }

    // Task / Bullet / Numbered list
    const taskMatch = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (taskMatch) {
      const box = taskMatch[1].toLowerCase() === "x" ? "☑" : "☐";
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="360"/></w:pPr>${renderInlineRunsXml(`${box} ${taskMatch[2]}`)}</w:p>`,
      );
      i++;
      continue;
    }

    const bulletMatch = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="360"/></w:pPr>${renderInlineRunsXml(`•  ${bulletMatch[1]}`)}</w:p>`,
      );
      i++;
      continue;
    }

    const numMatch = /^\s*(\d+\.)\s+(.*)$/.exec(line);
    if (numMatch) {
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="360"/></w:pPr>${renderInlineRunsXml(`${numMatch[1]} ${numMatch[2]}`)}</w:p>`,
      );
      i++;
      continue;
    }

    // Standard paragraph (join adjacent plain lines)
    const paraLines: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|>\s?|[-*+]\s|\d+\.\s|```|\|)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<w:p>${renderInlineRunsXml(paraLines.join(" "))}</w:p>`);
  }

  return blocks.join("");
}

/**
 * Generate a real, standards-compliant Microsoft Word / Google Docs `.docx` buffer
 * with zero third-party dependencies.
 */
export function buildDocxBuffer(markdown: string, title: string): Buffer {
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>
        <w:sz w:val="22"/>
        <w:color w:val="1C1B18"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr><w:spacing w:after="140" w:line="320" w:lineRule="auto"/></w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="240" w:after="160"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="111111"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:spacing w:before="220" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="1C1B18"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:pPr><w:spacing w:before="180" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="25"/><w:color w:val="292723"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:pPr><w:spacing w:before="140" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="22"/></w:rPr>
  </w:style>
</w:styles>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${escapeXml(title)}</dc:title>
  <dc:creator>CortexMD Zen Studio</dc:creator>
</cp:coreProperties>`;

  const bodyXml = markdownToWordBodyXml(markdown);
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildZipArchive([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rootRelsXml, "utf8") },
    { name: "word/_rels/document.xml.rels", data: Buffer.from(docRelsXml, "utf8") },
    { name: "word/styles.xml", data: Buffer.from(stylesXml, "utf8") },
    { name: "word/document.xml", data: Buffer.from(documentXml, "utf8") },
    { name: "docProps/core.xml", data: Buffer.from(coreXml, "utf8") },
  ]);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/**
 * Cleanly convert Google Docs HTML export into structured Markdown.
 */
export function htmlToMarkdown(html: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  let text = bodyMatch ? bodyMatch[1] : html;

  text = text
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n\n")
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, "\n#### $1\n\n")
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner) => {
      const stripped = inner.replace(/<[^>]+>/g, "").trim();
      return `\n> ${stripped.replace(/\n+/g, "\n> ")}\n\n`;
    })
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
      const stripped = decodeHtmlEntities(inner.replace(/<[^>]+>/g, ""));
      return `\n\`\`\`\n${stripped.trim()}\n\`\`\`\n\n`;
    })
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, "**$1**")
    .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, "*$1*")
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<\/(?:ul|ol)>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  return decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
