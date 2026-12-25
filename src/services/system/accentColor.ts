import { invoke } from "@tauri-apps/api/core";

export interface WindowsAccentPayload {
  hex: string;
  r: number;
  g: number;
  b: number;
  source: string;
}

export interface DerivedAccentPalette {
  primary: string;
  hover: string;
  pressed: string;
  subtle: string;
  foreground: string;
  focus: string;
  source: "windows-dwm" | "fallback";
}

const ACCENT_CSS_VARS = [
  "--accent-primary",
  "--accent-hover",
  "--accent-pressed",
  "--accent-subtle",
  "--accent-foreground",
  "--border-focus",
] as const;

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function toHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
  );
}

function mixRgb(
  r: number,
  g: number,
  b: number,
  targetR: number,
  targetG: number,
  targetB: number,
  amount: number
): [number, number, number] {
  return [
    clampByte(r + (targetR - r) * amount),
    clampByte(g + (targetG - g) * amount),
    clampByte(b + (targetB - b) * amount),
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function contrastRatio(
  rgb1: [number, number, number],
  rgb2: [number, number, number]
): number {
  const l1 = relativeLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const l2 = relativeLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function deriveAccentPalette(
  r: number,
  g: number,
  b: number,
  resolvedTheme: "light" | "dark"
): DerivedAccentPalette {
  const isDark = resolvedTheme === "dark";

  // Ensure adequate visibility on dark or light surfaces
  let primaryRgb: [number, number, number] = [r, g, b];
  const lum = relativeLuminance(r, g, b);
  if (isDark && lum < 0.2) {
    primaryRgb = mixRgb(r, g, b, 255, 255, 255, 0.35);
  } else if (!isDark && lum > 0.65) {
    primaryRgb = mixRgb(r, g, b, 0, 0, 0, 0.28);
  }

  const [pr, pg, pb] = primaryRgb;
  const hoverRgb = isDark
    ? mixRgb(pr, pg, pb, 255, 255, 255, 0.16)
    : mixRgb(pr, pg, pb, 255, 255, 255, 0.12);
  const pressedRgb = isDark
    ? mixRgb(pr, pg, pb, 0, 0, 0, 0.16)
    : mixRgb(pr, pg, pb, 0, 0, 0, 0.18);

  const whiteContrast = contrastRatio(primaryRgb, [255, 255, 255]);
  const darkTextRgb: [number, number, number] = [9, 19, 26];
  const darkContrast = contrastRatio(primaryRgb, darkTextRgb);
  const foreground = whiteContrast >= darkContrast ? "#ffffff" : "#09131a";

  const primary = toHex(pr, pg, pb);
  return {
    primary,
    hover: toHex(hoverRgb[0], hoverRgb[1], hoverRgb[2]),
    pressed: toHex(pressedRgb[0], pressedRgb[1], pressedRgb[2]),
    subtle: `rgba(${pr}, ${pg}, ${pb}, ${isDark ? 0.15 : 0.1})`,
    foreground,
    focus: primary,
    source: "windows-dwm",
  };
}

export function applyAccentPalette(palette: DerivedAccentPalette | null): void {
  const root = document.documentElement;
  if (!palette) {
    for (const key of ACCENT_CSS_VARS) {
      root.style.removeProperty(key);
    }
    root.removeAttribute("data-accent-source");
    return;
  }

  root.style.setProperty("--accent-primary", palette.primary);
  root.style.setProperty("--accent-hover", palette.hover);
  root.style.setProperty("--accent-pressed", palette.pressed);
  root.style.setProperty("--accent-subtle", palette.subtle);
  root.style.setProperty("--accent-foreground", palette.foreground);
  root.style.setProperty("--border-focus", palette.focus);
  root.setAttribute("data-accent-source", palette.source);
}

export async function fetchWindowsAccentColor(): Promise<WindowsAccentPayload | null> {
  try {
    const result = await invoke<WindowsAccentPayload | null>(
      "get_windows_accent_color"
    );
    if (!result || typeof result.r !== "number" || typeof result.g !== "number" || typeof result.b !== "number") {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}
