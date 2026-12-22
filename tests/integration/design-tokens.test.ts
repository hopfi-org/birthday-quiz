import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The visual language is defined once, as design tokens (CSS custom properties) in `tokens.css`. These checks read
 * the stylesheets as files: they keep colours out of the view CSS and the palette's text readable (WCAG AA).
 */
const STYLES = "src/client/styles";
const TOKENS = join(STYLES, "tokens.css");

const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|:\s*(?:white|black)\b/i;

describe("design tokens", () => {
  it("are the only place a colour is written down", () => {
    const viewCss = readdirSync(STYLES).filter((f) => f.endsWith(".css") && f !== "tokens.css");
    expect(viewCss.length).toBeGreaterThan(0);
    for (const file of viewCss) {
      const lines = readFileSync(join(STYLES, file), "utf8").split("\n");
      const offending = lines.map((line, i) => `${file}:${i + 1}: ${line.trim()}`).filter((l) => COLOUR_LITERAL.test(l.split(": ").slice(1).join(": ")));
      expect(offending).toEqual([]);
    }
  });

  // Each theme's text colours, on each background they are used on.
  const PAIRS: [text: string, background: string][] = [
    ["--color-text", "--color-bg"],
    ["--color-text", "--color-surface"],
    ["--color-text-muted", "--color-bg"],
    ["--color-text-muted", "--color-surface"],
    ["--color-error", "--color-bg"],
    ["--color-error", "--color-surface"],
    ["--color-success", "--color-bg"],
    ["--color-success", "--color-surface"],
    ["--color-link", "--color-bg"],
    ["--color-on-accent", "--color-accent"],
    ["--color-on-badge", "--badge-1"],
    ["--color-on-badge", "--badge-2"],
    ["--color-on-badge", "--badge-3"],
    ["--color-on-badge", "--badge-4"],
    ["--color-on-badge", "--badge-5"],
    ["--color-on-badge", "--badge-6"],
  ];

  for (const theme of ["light", "dark"] as const) {
    it(`keep text readable in the ${theme} theme (contrast at least 4.5:1)`, () => {
      const tokens = themeTokens(readFileSync(TOKENS, "utf8"), theme);
      const failing = PAIRS.map(([fg, bg]) => ({ fg, bg, ratio: contrast(resolve(tokens, fg), resolve(tokens, bg)) }))
        .filter((p) => p.ratio < 4.5)
        .map((p) => `${p.fg} on ${p.bg}: ${p.ratio.toFixed(2)}`);
      expect(failing).toEqual([]);
    });

    // WCAG 1.4.11: the outlines that make buttons, fields and cards recognisable, and the focus ring, need 3:1.
    it(`keep outlines and the focus ring visible in the ${theme} theme (contrast at least 3:1)`, () => {
      const tokens = themeTokens(readFileSync(TOKENS, "utf8"), theme);
      const failing = (["--color-border", "--color-focus"] as const)
        .flatMap((edge) => ["--color-bg", "--color-surface"].map((bg) => ({ edge, bg, ratio: contrast(resolve(tokens, edge), resolve(tokens, bg)) })))
        .filter((p) => p.ratio < 3)
        .map((p) => `${p.edge} on ${p.bg}: ${p.ratio.toFixed(2)}`);
      expect(failing).toEqual([]);
    });
  }

  // The Presenter Screen and the Player View are always dark: their own colours, on the surfaces they are used on.
  it("keep the Leaderboard's colours readable on the dark screens (contrast at least 4.5:1)", () => {
    const tokens = themeTokens(readFileSync(TOKENS, "utf8"), "dark");
    const pairs: [string, string][] = [
      ...["--medal-gold", "--medal-silver", "--medal-bronze", "--movement-up", "--movement-down", "--color-text-muted"].map(
        (fg): [string, string] => [fg, "--presenter-tile"],
      ),
      ["--color-text", "--presenter-highlight"],
      ["--movement-up", "--color-bg"],
      ["--movement-down", "--color-bg"],
    ];
    const failing = pairs
      .map(([fg, bg]) => ({ fg, bg, ratio: contrast(resolve(tokens, fg), resolve(tokens, bg)) }))
      .filter((p) => p.ratio < 4.5)
      .map((p) => `${p.fg} on ${p.bg}: ${p.ratio.toFixed(2)}`);
    expect(failing).toEqual([]);
  });

  it("contrast is computed as WCAG defines it", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});

/** The custom properties a theme sees: `:root` first, then the block for `[data-theme="<theme>"]`. */
function themeTokens(css: string, theme: string): Map<string, string> {
  const tokens = new Map<string, string>();
  const blocks = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const apply = (selectorMatches: (s: string) => boolean) => {
    for (const [, selector, body] of blocks) {
      if (!selector.split(",").some((s) => selectorMatches(s.trim()))) continue;
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens.set(name, value.trim());
    }
  };
  apply((s) => s === ":root");
  apply((s) => s === `[data-theme="${theme}"]` || s === `:root[data-theme="${theme}"]`);
  return tokens;
}

/** Follows `var(--x)` references to a hex colour. */
function resolve(tokens: Map<string, string>, name: string): string {
  let value = tokens.get(name);
  for (let hops = 0; value?.startsWith("var("); hops++) {
    if (hops > 10) throw new Error(`${name}: reference loop`);
    value = tokens.get(/var\((--[\w-]+)/.exec(value)![1]);
  }
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name}: expected a 6-digit hex colour, got ${value}`);
  return value;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
