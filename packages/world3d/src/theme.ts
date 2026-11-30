// [Diubah oleh Gemini - 2026-11-29] Pembaca token warna CSS runtime dari document.documentElement (tema gelap/terang otomatis)

export interface WorldThemeTokens {
  canvas: string;
  grid: string;
  line: string;
  lineStrong: string;
  accent: string;
  accentInk: string;
  accentWash: string;
  info: string;
  live: string;
  wireRed: string;
  danger: string;
  focus: string;
  surface0: string;
  surface1: string;
  surface2: string;
  surface3: string;
  surfaceHover: string;
  text: string;
  textMuted: string;
  fontUi: string;
  fontMono: string;
  fontDisplay: string;
  isLight: boolean;
}

const DARK_FALLBACKS: Omit<WorldThemeTokens, "isLight"> = {
  canvas: "#202a28",
  grid: "#41514a",
  line: "#35413d",
  lineStrong: "#52635b",
  accent: "#efc376",
  accentInk: "#292219",
  accentWash: "#41392b",
  info: "#8fcecc",
  live: "#99d9b1",
  wireRed: "#eb7d65",
  danger: "#ffab98",
  focus: "#f5cf85",
  surface0: "#131919",
  surface1: "#1b2323",
  surface2: "#222c2b",
  surface3: "#2c3735",
  surfaceHover: "#364440",
  text: "#f0f2e9",
  textMuted: "#b1beb6",
  fontUi: "'Segoe UI', system-ui, sans-serif",
  fontMono: "Consolas, 'Courier New', monospace",
  fontDisplay: "Bahnschrift, 'Segoe UI', system-ui, sans-serif",
};

function readVar(style: CSSStyleDeclaration | null, name: string, fallback: string): string {
  const val = style?.getPropertyValue(name)?.trim();
  return val && val.length > 0 ? val : fallback;
}

function estimateLuminance(hex: string): number {
  const clean = hex.trim();
  const m = /^#([0-9a-f]{6})$/i.exec(clean);
  if (!m) return 0.1;
  const num = Number.parseInt(m[1]!, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function readWorldThemeTokens(root: Element | null = typeof document !== "undefined" ? document.documentElement : null): WorldThemeTokens {
  const style =
    root && typeof window !== "undefined" && typeof window.getComputedStyle === "function"
      ? window.getComputedStyle(root)
      : null;

  const canvas = readVar(style, "--canvas", DARK_FALLBACKS.canvas);
  const themeAttr = root?.getAttribute("data-theme");
  const isLight = themeAttr === "light" || (themeAttr !== "dark" && estimateLuminance(canvas) > 0.5);

  return {
    canvas,
    grid: readVar(style, "--grid", DARK_FALLBACKS.grid),
    line: readVar(style, "--line", DARK_FALLBACKS.line),
    lineStrong: readVar(style, "--line-strong", DARK_FALLBACKS.lineStrong),
    accent: readVar(style, "--accent", DARK_FALLBACKS.accent),
    accentInk: readVar(style, "--accent-ink", DARK_FALLBACKS.accentInk),
    accentWash: readVar(style, "--accent-wash", DARK_FALLBACKS.accentWash),
    info: readVar(style, "--info", DARK_FALLBACKS.info),
    live: readVar(style, "--live", DARK_FALLBACKS.live),
    wireRed: readVar(style, "--wire-red", DARK_FALLBACKS.wireRed),
    danger: readVar(style, "--danger", DARK_FALLBACKS.danger),
    focus: readVar(style, "--focus", DARK_FALLBACKS.focus),
    surface0: readVar(style, "--surface-0", DARK_FALLBACKS.surface0),
    surface1: readVar(style, "--surface-1", DARK_FALLBACKS.surface1),
    surface2: readVar(style, "--surface-2", DARK_FALLBACKS.surface2),
    surface3: readVar(style, "--surface-3", DARK_FALLBACKS.surface3),
    surfaceHover: readVar(style, "--surface-hover", DARK_FALLBACKS.surfaceHover),
    text: readVar(style, "--text", DARK_FALLBACKS.text),
    textMuted: readVar(style, "--text-muted", DARK_FALLBACKS.textMuted),
    fontUi: readVar(style, "--font-ui", DARK_FALLBACKS.fontUi),
    fontMono: readVar(style, "--font-mono", DARK_FALLBACKS.fontMono),
    fontDisplay: readVar(style, "--font-display", DARK_FALLBACKS.fontDisplay),
    isLight,
  };
}

export function observeThemeChanges(onChange: () => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  const observer = new MutationObserver(() => onChange());
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  return () => observer.disconnect();
}
