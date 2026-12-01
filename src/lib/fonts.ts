import { ZenFontFamily } from "./types";

export interface ZenFontOption {
  id: ZenFontFamily;
  label: string;
  vibe: string;
  className: string;
  exportCss: string;
  isSerif?: boolean;
}

export const ZEN_FONT_OPTIONS: ZenFontOption[] = [
  {
    id: "grotesk",
    label: "Space Grotesk",
    vibe: "Neo-Brutalist",
    className: "zen-font-grotesk",
    exportCss: '"Space Grotesk", "Helvetica Neue", Helvetica, Arial, sans-serif',
  },
  {
    id: "swiss",
    label: "IBM Plex Sans",
    vibe: "Swiss Grid",
    className: "zen-font-swiss",
    exportCss: '"IBM Plex Sans", "Helvetica Neue", Helvetica, Arial, sans-serif',
  },
  {
    id: "plex-mono",
    label: "IBM Plex Mono",
    vibe: "Technical",
    className: "zen-font-plex-mono",
    exportCss: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "space-mono",
    label: "Space Mono",
    vibe: "Architectural",
    className: "zen-font-space-mono",
    exportCss: '"Space Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "jetbrains",
    label: "JetBrains Mono",
    vibe: "Utilitarian",
    className: "zen-font-jetbrains",
    exportCss: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "editorial",
    label: "Newsreader",
    vibe: "Editorial",
    className: "zen-font-editorial",
    exportCss: '"Newsreader", Georgia, Cambria, "Times New Roman", serif',
    isSerif: true,
  },
];

export function normalizeZenFontFamily(input?: string | null): ZenFontFamily {
  if (!input) return "grotesk";
  if (input === "serif") return "editorial";
  if (input === "sans") return "grotesk";
  if (input === "mono") return "plex-mono";
  const found = ZEN_FONT_OPTIONS.find((f) => f.id === input);
  return found ? found.id : "grotesk";
}

export function getZenFontOption(input?: string | null): ZenFontOption {
  const id = normalizeZenFontFamily(input);
  return ZEN_FONT_OPTIONS.find((f) => f.id === id) || ZEN_FONT_OPTIONS[0];
}
