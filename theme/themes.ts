/**
 * DS Nexus — theme registry.
 *
 * The colours themselves live in `src/styles/themes.css`; this file is the
 * *catalogue*: the ids TypeScript will enforce, the human labels the picker
 * shows, and four swatch hexes per mode so the picker can preview a theme
 * without mounting it.
 *
 * Swatch hexes are duplicated from the CSS on purpose — they are only ever used
 * for the preview chips. Nothing in the running UI reads a literal colour, so
 * a drift here can never break a screen, and `themes.test.ts` keeps the two
 * lists honest about which ids exist.
 */

export const THEME_IDS = [
  "midnight",
  "commerce",
  "nord",
  "emerald",
  "royal",
  "sunset",
  "rose",
  "cyber",
  "slate",
  "paper",
  "contrast",
  "aura",
  "aurawarm",
  "auraocean",
  "auraforest",
  "aurapurple",
  "auramono",
  "auraslate",
  "aurapaper",
  "auranord",
  "auracrimson",
  "auraemerald",
  "aurasunset",
  "auracyberpunk",
  "aurarosepine",
  "auradracula",
  "auragold",
  "auraarctic",
  "aurasand",
  "auramidnight",
  "auraneon",
] as const;

export const isAuraTheme = (id: string) => id.startsWith("aura");

export type ThemeId = (typeof THEME_IDS)[number];

export const THEME_MODES = ["dark", "light"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** canvas, surface, brand, accent — in that order. */
export type Swatch = readonly [string, string, string, string];

export interface ThemeMeta {
  readonly id: ThemeId;
  readonly name: string;
  readonly tagline: string;
  /** Mode the theme was designed in; the picker starts here. */
  readonly defaultMode: ThemeMode;
  readonly swatch: Readonly<Record<ThemeMode, Swatch>>;
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: "midnight",
    name: "Midnight Pro",
    tagline: "Deep navy — the default face of DS Nexus",
    defaultMode: "dark",
    swatch: {
      dark: ["#0b1020", "#141b33", "#4f7cff", "#22d3ee"],
      light: ["#f5f7fd", "#ffffff", "#2e5bd8", "#0e7490"],
    },
  },
  {
    id: "commerce", name: "Commerce Blue", tagline: "Shopping-inspired blue and yellow for a modern retail counter", defaultMode: "light",
    swatch: { dark: ["#0b1425", "#142139", "#79a9ff", "#ffd54f"], light: ["#f1f5fb", "#ffffff", "#2057cf", "#e5aa00"] },
  },
  {
    id: "nord",
    name: "Aqua Glass",
    tagline: "Arctic blue-grey, low glare for long shifts",
    defaultMode: "dark",
    swatch: {
      dark: ["#2e3440", "#333b49", "#88c0d0", "#b48ead"],
      light: ["#eceff4", "#ffffff", "#42758a", "#8a5f86"],
    },
  },
  {
    id: "emerald",
    name: "Emerald Retail",
    tagline: "Cash green — profit reads at a glance",
    defaultMode: "dark",
    swatch: {
      dark: ["#071410", "#0f231d", "#2fbf7f", "#f5b544"],
      light: ["#f2faf6", "#ffffff", "#08794f", "#936015"],
    },
  },
  {
    id: "royal",
    name: "Royal Purple",
    tagline: "Premium feel for the owner command center",
    defaultMode: "dark",
    swatch: {
      dark: ["#120a24", "#1e1539", "#a06bff", "#ffb3d9"],
      light: ["#f8f5ff", "#ffffff", "#7233d8", "#b83280"],
    },
  },
  {
    id: "sunset",
    name: "Sunset Orange",
    tagline: "Warm and high-energy for the retail floor",
    defaultMode: "dark",
    swatch: {
      dark: ["#180c07", "#26170f", "#ff7a2f", "#ffd166"],
      light: ["#fff8f3", "#ffffff", "#bc4706", "#9a6600"],
    },
  },
  {
    id: "rose",
    name: "Rose Gold",
    tagline: "Soft magenta — accessories and gifts",
    defaultMode: "dark",
    swatch: {
      dark: ["#16090f", "#24121a", "#ff5d8f", "#a78bfa"],
      light: ["#fff5f8", "#ffffff", "#d81e60", "#6d3fd4"],
    },
  },
  {
    id: "cyber",
    name: "Cyber Neon",
    tagline: "Near-black with neon — the shop-window look",
    defaultMode: "dark",
    swatch: {
      dark: ["#05070d", "#0b1120", "#00e5ff", "#ff2bd6"],
      light: ["#f2f6f8", "#ffffff", "#007b95", "#c0009c"],
    },
  },
  {
    id: "slate",
    name: "Carbon Black",
    tagline: "Monochrome — nothing competes with the numbers",
    defaultMode: "dark",
    swatch: {
      dark: ["#0e1013", "#191d22", "#d7dbe0", "#8b95a1"],
      light: ["#f4f5f7", "#ffffff", "#2b3138", "#5c6673"],
    },
  },
  {
    id: "paper",
    name: "Pearl Light",
    tagline: "Warm paper — closest match to a printed invoice",
    defaultMode: "light",
    swatch: {
      dark: ["#14120e", "#211d18", "#c99a3f", "#7fa88a"],
      light: ["#f7f3ea", "#fffdf8", "#8a5a1a", "#2f6b4a"],
    },
  },
  {
    id: "contrast",
    name: "High Contrast",
    tagline: "Accessibility — AAA text, borders always visible",
    defaultMode: "light",
    swatch: {
      dark: ["#000000", "#0a0a0a", "#ffe600", "#00ffff"],
      light: ["#ffffff", "#ffffff", "#0000cc", "#7a0099"],
    },
  },
  { id: "aura", name: "Aura Orange", tagline: "Signature orange, graphite or cool white.", defaultMode: "dark", swatch: {"dark": ["#050506", "#101015", "#ff5400", "#ff5400"], "light": ["#f6f7fb", "#ffffff", "#ff5400", "#cc4300"]} },
  { id: "aurawarm", name: "Warm Light", tagline: "Warm cream and orange.", defaultMode: "light", swatch: {"light": ["#f4f1ec", "#ffffff", "#e2680f", "#c0580d"], "dark": ["#110a06", "#1c1515", "#e2680f", "#e2680f"]} },
  { id: "auraocean", name: "Deep Ocean", tagline: "Deep navy, electric ocean.", defaultMode: "dark", swatch: {"dark": ["#0a1420", "#122234", "#ff8c42", "#ff8c42"], "light": ["#f6f2f3", "#fffaf6", "#ff8c42", "#a65b2b"]} },
  { id: "auraforest", name: "Forest", tagline: "Deep green and amber.", defaultMode: "dark", swatch: {"dark": ["#0c1410", "#14261c", "#f5a623", "#f5a623"], "light": ["#f6f3f1", "#fffbf5", "#f5a623", "#936415"]} },
  { id: "aurapurple", name: "Midnight Purple", tagline: "Violet with pink accents.", defaultMode: "dark", swatch: {"dark": ["#100a1c", "#1c1430", "#ff7ac6", "#ff7ac6"], "light": ["#f6f1f9", "#fff9fc", "#ff7ac6", "#a64f81"]} },
  { id: "auramono", name: "Minimal Mono", tagline: "Minimal ink and paper.", defaultMode: "light", swatch: {"light": ["#fafafa", "#ffffff", "#111111", "#111111"], "dark": ["#060607", "#101015", "#111111", "#7c7c7c"]} },
  { id: "auraslate", name: "Graphite Slate", tagline: "Cool blue on graphite.", defaultMode: "dark", swatch: {"dark": ["#141517", "#1e2023", "#8ab4f8", "#8ab4f8"], "light": ["#f1f4fb", "#fafcff", "#8ab4f8", "#5a75a1"]} },
  { id: "aurapaper", name: "Warm Paper", tagline: "Natural sepia and cream.", defaultMode: "light", swatch: {"light": ["#f5f1e8", "#fbf8f1", "#a86b32", "#97602d"], "dark": ["#0e0b08", "#181517", "#a86b32", "#ac723c"]} },
  { id: "auranord", name: "Nord Frost", tagline: "Desaturated frost blue.", defaultMode: "dark", swatch: {"dark": ["#2e3440", "#3b4252", "#88c0d0", "#88c0d0"], "light": ["#f1f5f9", "#fafcfd", "#88c0d0", "#52737d"]} },
  { id: "auracrimson", name: "Crimson", tagline: "Crimson and charcoal.", defaultMode: "dark", swatch: {"dark": ["#140d0e", "#201617", "#e5484d", "#e5484d"], "light": ["#f5eff3", "#fef7f7", "#e5484d", "#c33d41"]} },
  { id: "auraemerald", name: "Emerald", tagline: "Fresh green on deep forest.", defaultMode: "dark", swatch: {"dark": ["#0a1512", "#12211c", "#10b981", "#10b981"], "light": ["#ecf4f6", "#f4fcf9", "#10b981", "#0b825a"]} },
  { id: "aurasunset", name: "Sunset", tagline: "Rose and deep wine.", defaultMode: "dark", swatch: {"dark": ["#1a1013", "#2a1a20", "#fb7185", "#fb7185"], "light": ["#f6f1f6", "#fff9fa", "#fb7185", "#b04f5d"]} },
  { id: "auracyberpunk", name: "Cyberpunk", tagline: "Neon yellow and violet.", defaultMode: "dark", swatch: {"dark": ["#0d0221", "#1a0b3d", "#f0db4f", "#f0db4f"], "light": ["#f6f6f3", "#fefdf7", "#f0db4f", "#786e28"]} },
  { id: "aurarosepine", name: "Rose Pine", tagline: "Dusty rose and lilac.", defaultMode: "dark", swatch: {"dark": ["#191724", "#26233a", "#ebbcba", "#ebbcba"], "light": ["#f6f4f8", "#fefcfc", "#ebbcba", "#816766"]} },
  { id: "auradracula", name: "Dracula", tagline: "Lavender and slate.", defaultMode: "dark", swatch: {"dark": ["#282a36", "#343746", "#bd93f9", "#bd93f9"], "light": ["#f3f2fb", "#fcfaff", "#bd93f9", "#7b60a2"]} },
  { id: "auragold", name: "Gold", tagline: "Gold on warm black.", defaultMode: "dark", swatch: {"dark": ["#12100a", "#221d10", "#d4af37", "#d4af37"], "light": ["#f4f4f2", "#fdfbf6", "#d4af37", "#7f6921"]} },
  { id: "auraarctic", name: "Arctic", tagline: "Icy blue and crisp white.", defaultMode: "light", swatch: {"light": ["#f0f4f8", "#ffffff", "#0ea5e9", "#0a7caf"], "dark": ["#050e12", "#101821", "#0ea5e9", "#0ea5e9"]} },
  { id: "aurasand", name: "Sand", tagline: "Terracotta and sand.", defaultMode: "light", swatch: {"light": ["#f4efe6", "#fbf8f1", "#c2703d", "#a55f34"], "dark": ["#0f0b09", "#1a1517", "#c2703d", "#c2703d"]} },
  { id: "auramidnight", name: "Midnight", tagline: "Indigo on near black.", defaultMode: "dark", swatch: {"dark": ["#05060a", "#0f121a", "#6366f1", "#6b6ef2"], "light": ["#eff0fb", "#f8f8fe", "#6366f1", "#5e61e5"]} },
  { id: "auraneon", name: "Neon", tagline: "Mint glow and near black.", defaultMode: "dark", swatch: {"dark": ["#0a0a0f", "#15151f", "#00ffc8", "#00ffc8"], "light": ["#ebf7f9", "#f4fffd", "#00ffc8", "#008064"]} },
] as const;

/** Layout density. Drives `--density`, which every gap/pad/row-height derives from. */
export const FONT_CHOICES = [
  { id: "auto", name: "Theme default" },
  { id: "oswald", name: "Oswald" },
  { id: "inter", name: "Inter" },
  { id: "poppins", name: "Poppins" },
  { id: "space", name: "Space Grotesk" },
  { id: "outfit", name: "Outfit" },
  { id: "mono", name: "JetBrains Mono" },
  { id: "device", name: "Original / device" },
] as const;
export type FontChoice = (typeof FONT_CHOICES)[number]["id"];
export const isFontChoice = (v: unknown): v is FontChoice => FONT_CHOICES.some(f => f.id === v);

/** Layout density options. */
export const DENSITIES = ["compact", "cosy", "roomy"] as const;
export type Density = (typeof DENSITIES)[number];

export const DENSITY_SCALE: Readonly<Record<Density, number>> = {
  compact: 0.86,
  cosy: 1,
  roomy: 1.14,
};

/** Global text scale. Multiplies the root font-size, so the whole UI grows. */
export const TEXT_SIZES = ["sm", "md", "lg", "xl"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const TEXT_SCALE: Readonly<Record<TextSize, number>> = {
  sm: 0.92,
  md: 1,
  lg: 1.08,
  xl: 1.18,
};

const THEME_BY_ID = new Map<ThemeId, ThemeMeta>(THEMES.map((t) => [t.id, t]));

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_BY_ID.has(value as ThemeId);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "dark" || value === "light";
}

/** Never throws: an unknown id (stale localStorage, hand-edited settings row)
 *  falls back to Midnight rather than rendering an unthemed white screen. */
export function getTheme(id: string | null | undefined): ThemeMeta {
  const found = isThemeId(id) ? THEME_BY_ID.get(id) : undefined;
  return found ?? (THEMES[0] as ThemeMeta);
}

