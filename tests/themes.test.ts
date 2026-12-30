// @ts-expect-error The app has no Node types; the tests run in Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tint } from '../src/lib/petSheet';
import { THEMES, themeFor, type ThemeName } from '../src/lib/themes';

const css: string = readFileSync('src/styles/app.css', 'utf8');

/** The theme's variables, as the stylesheet's palette rules give them (in order). */
function vars(name: ThemeName): Record<string, string> {
  const out: Record<string, string> = {};
  const palette = css.slice(0, css.indexOf('* {\n  box-sizing'));
  for (const m of palette.matchAll(/\n([^{}/]+)\{([^}]*)\}/g)) {
    const on = m[1].split(',').map((x) => x.trim());
    if (!on.includes('[data-theme]') && !on.includes(`[data-theme='${name}']`)) continue;
    for (const d of m[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[d[1]] = d[2];
  }
  return out;
}
function hex(v: Record<string, string>, name: string): string {
  let x = v[name];
  while (x.startsWith('var(')) x = v[x.slice(4, -1)];
  return x.length === 4 ? `#${[...x.slice(1)].map((c) => c + c).join('')}` : x;
}
function light(h: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('themes', () => {
  it('follows the system between 白天世界 and EYES終端, and for a theme it does not know', () => {
    expect([themeFor('system', false), themeFor('system', true), themeFor('glitch', false), themeFor('toString', false)]).toEqual(['light', 'dark', 'glitch', 'light']);
  });
  it.each(Object.keys(THEMES) as ThemeName[])('%s: the system bars have the page colour', (name) => {
    expect(hex(vars(name), '--bg')).toBe(THEMES[name].bar);
  });
  it.each(['glitch', 'random', 'mint'] as const)('%s: what is written can be read', (name) => {
    const v = vars(name);
    for (const back of ['--bg', '--side', '--panel']) {
      for (const text of ['--text', '--text-2', '--accent', ...(THEMES[name].dark ? ['--c-red', '--c-blue', '--c-purple'] : [])]) expect(contrast(hex(v, text), hex(v, back)), `${text} on ${back}`).toBeGreaterThan(4.5);
      expect(contrast(hex(v, '--text-3'), hex(v, back)), `--text-3 on ${back}`).toBeGreaterThan(3);
    }
  });
  it.each(['light', 'glitch', 'random', 'mint'] as const)('%s: what is written on a filled button can be read', (name) => {
    const v = vars(name);
    for (const [text, back] of [['--on-solid', '--solid'], ['--on-solid-2', '--solid-2'], ['--on-fab', '--fab']]) expect(contrast(hex(v, text), hex(v, back)), back).toBeGreaterThan(4.5);
  });
});

describe('the 桌寵 in a theme', () => {
  it('turns the green of its eye, and leaves the metal', () => {
    const px = (r: number, g: number, b: number) => new Uint8ClampedArray([r, g, b, 255]);
    const green = [110, 200, 30] as const;
    const as = (theme: Parameters<typeof tint>[1], from: readonly [number, number, number]) => {
      const p = px(...from);
      tint(p, theme);
      return [...p.slice(0, 3)];
    };
    expect(as('dark', green)).toEqual([...green]);
    const [r, g, b] = as('glitch', green);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r); // cyan-blue
    const amber = as('random', green);
    expect(amber[0]).toBeGreaterThan(amber[1]);
    expect(amber[1]).toBeGreaterThan(amber[2]);
    const mint = as('light', green);
    expect(mint[2]).toBeGreaterThan(mint[0]);
    expect(as('glitch', [150, 152, 148])).toEqual([150, 152, 148]);
  });
  it('is the same before the app loads (boot-lang.js)', () => {
    const boot = readFileSync('public/boot-lang.js', 'utf8') as string;
    for (const [name, t] of Object.entries(THEMES)) expect(boot).toContain(`${name}: '${t.bar}'`);
  });
});
