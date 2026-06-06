// Reader display settings: persisted globally (localStorage), applied to epubjs.

export type Scheme = "paper" | "light" | "sepia" | "dark";
export type FontKey = "original" | "literata" | "atkinson" | "dyslexic";
export type Layout = "paginated" | "scrolled";
export type Images = "show" | "hide";

export interface ReaderSettings {
  scheme: Scheme;
  font: FontKey;
  fontSize: number; // percent
  layout: Layout;
  images: Images;   // "show" = scale to fit page; "hide" = replace with alt text
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  scheme: "paper",
  font: "original",
  fontSize: 100,
  layout: "paginated",
  images: "show",
};

export const MIN_FONT_SIZE = 70;
export const MAX_FONT_SIZE = 180;
export const FONT_STEP = 10;

const KEY = "reader-settings";

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: ReaderSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

// bg = viewer/page background, fg = text colour ("" = leave the book's own colour)
export const SCHEMES: Record<Scheme, { label: string; bg: string; fg: string }> = {
  paper: { label: "Paper", bg: "#f5f0e8", fg: "" },
  light: { label: "Light", bg: "#ffffff", fg: "#111111" },
  sepia: { label: "Sepia", bg: "#f4ecd8", fg: "#5b4636" },
  dark:  { label: "Dark",  bg: "#121212", fg: "#cfcfcf" },
};

export const FONTS: Record<FontKey, { label: string; stack: string }> = {
  original: { label: "Original",     stack: "" },
  literata: { label: "Literata",     stack: "'Literata', Georgia, serif" },
  atkinson: { label: "Atkinson Sans", stack: "'Atkinson Hyperlegible', system-ui, sans-serif" },
  dyslexic: { label: "OpenDyslexic", stack: "'OpenDyslexic', sans-serif" },
};

// @font-face rules injected into every chapter iframe (absolute, same-origin URLs).
export function fontFaceCss(): string {
  const o = location.origin;
  return `
    @font-face { font-family:'Literata'; font-weight:400; font-style:normal; font-display:swap; src:url('${o}/fonts/literata-400.woff2') format('woff2'); }
    @font-face { font-family:'Literata'; font-weight:700; font-style:normal; font-display:swap; src:url('${o}/fonts/literata-700.woff2') format('woff2'); }
    @font-face { font-family:'Literata'; font-weight:400; font-style:italic; font-display:swap; src:url('${o}/fonts/literata-400-italic.woff2') format('woff2'); }
    @font-face { font-family:'Atkinson Hyperlegible'; font-weight:400; font-style:normal; font-display:swap; src:url('${o}/fonts/atkinson-400.woff2') format('woff2'); }
    @font-face { font-family:'Atkinson Hyperlegible'; font-weight:700; font-style:normal; font-display:swap; src:url('${o}/fonts/atkinson-700.woff2') format('woff2'); }
    @font-face { font-family:'OpenDyslexic'; font-weight:400; font-style:normal; font-display:swap; src:url('${o}/fonts/opendyslexic-400.woff2') format('woff2'); }
    @font-face { font-family:'OpenDyslexic'; font-weight:700; font-style:normal; font-display:swap; src:url('${o}/fonts/opendyslexic-700.woff2') format('woff2'); }
  `;
}

// Apply font/scheme/size to a live epubjs rendition. Returns the page background.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applySettings(rendition: any, s: ReaderSettings): string {
  const themes = rendition?.themes;
  if (!themes) return SCHEMES[s.scheme].bg;
  // override(prop, value, important); empty value removes the property (revert to book CSS).
  // NOTE: font-family is handled separately (a universal `*` rule) so decorative
  // chapter titles convert too — see applyFont() in Reader.tsx.
  // Only force a size when the user changed it; at 100% leave the book's own
  // sizing alone (forcing it can distort paginated layout).
  themes.override("font-size", s.fontSize === 100 ? "" : `${s.fontSize}%`, true);
  themes.override("color", SCHEMES[s.scheme].fg, true);
  themes.override("background", SCHEMES[s.scheme].bg, true);
  return SCHEMES[s.scheme].bg;
}
