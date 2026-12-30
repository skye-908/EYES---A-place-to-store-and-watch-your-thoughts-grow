/** The colour themes. Their colours are in app.css ([data-theme]); `light` and `dark` keep the names they are stored under. */
export type ThemeName = 'light' | 'dark' | 'glitch' | 'random' | 'mint';
export type Theme = ThemeName | 'system';

/** `bar`: the page's background, for the system bars. */
export const THEMES: Record<ThemeName, { dark: boolean; bar: string }> = {
  light: { dark: false, bar: '#f0ffd9' },
  dark: { dark: true, bar: '#1c2f15' },
  glitch: { dark: true, bar: '#0e1326' },
  random: { dark: true, bar: '#6f3004' },
  mint: { dark: false, bar: '#f3faf7' },
};

/** What to show for a choice (one this version does not know counts as the system's). */
export function themeFor(choice: string, systemDark: boolean): ThemeName {
  return Object.hasOwn(THEMES, choice) ? (choice as ThemeName) : systemDark ? 'dark' : 'light';
}
