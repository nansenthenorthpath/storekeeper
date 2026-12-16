import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/shared/styles/tokens.css'), 'utf8');

type Rgba = [number, number, number, number];

function theme(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

function parse(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)).concat(1) as Rgba;
  const rgb = value.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  if (rgb) return rgb.slice(1).map(Number) as Rgba;
  throw new Error(`Cannot parse colour ${value}`);
}

const over = ([r, g, b, a]: Rgba, [R, G, B]: Rgba): Rgba => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
const luminance = ([r, g, b]: Rgba) =>
  [r, g, b]
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const ratio = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const light = theme(':root');
const themes = { light, dark: { ...light, ...theme(":root[data-theme='dark']") } };

describe.each(Object.entries(themes))('%s theme contrast', (_name, tokens) => {
  const colour = (name: string) => parse(tokens[name]!);

  it.each(['text-1', 'text-2', 'text-3'].flatMap((t) => ['canvas', 'surface', 'surface-2'].map((b) => [t, b])))('%s on %s', (text, background) => {
    expect(ratio(colour(text!), colour(background!))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['ok', 'warn', 'danger', 'neutral'])('%s pill text on its tint', (tone) => {
    expect(ratio(colour(tone), over(colour(`${tone}-soft`), colour('surface')))).toBeGreaterThanOrEqual(4.5);
  });

  it('accent-ink on accent', () => {
    expect(ratio(colour('accent-ink'), colour('accent'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['text-1', 'text-2'].flatMap((t) => ['surface', 'text-1'].map((under) => [t, under])))('%s on strong glass with %s scrolling under it', (text, under) => {
    expect(ratio(colour(text!), over(colour('glass-fill-strong'), colour(under!)))).toBeGreaterThanOrEqual(4.5);
  });

  it('muted text on a selected row', () => {
    expect(ratio(colour('text-2'), over(colour('accent-soft'), colour('surface')))).toBeGreaterThanOrEqual(4.5);
  });
});

const moreContrast = css.slice(css.indexOf('@media (prefers-contrast: more)'));
function contrastTheme(selector: string): Record<string, string> {
  const start = moreContrast.indexOf(`${selector} {`);
  const block = moreContrast.slice(start, moreContrast.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

describe.each([
  ['light', { ...themes.light, ...contrastTheme(':root:root') }],
  ['dark', { ...themes.dark, ...contrastTheme(":root:root[data-theme='dark']") }],
])('%s theme with increased contrast', (_name, tokens: Record<string, string>) => {
  const colour = (name: string) => parse(tokens[name]!);

  it.each(['canvas', 'surface', 'surface-2'])('tertiary text on %s reaches 7:1', (background) => {
    expect(ratio(colour('text-3'), colour(background))).toBeGreaterThanOrEqual(7);
  });

  it('control borders reach 3:1', () => {
    expect(ratio(over(colour('line-strong'), colour('surface')), colour('surface'))).toBeGreaterThanOrEqual(3);
  });
});
