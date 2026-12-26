// The theme and font on the page, for each window (the app, and the 桌寵 on the desktop).
import { useEffect, useSyncExternalStore } from 'react';
import { THEMES, themeFor, type ThemeName } from '../lib/themes';
import { useUI } from './ui';

const dark = () => window.matchMedia('(prefers-color-scheme: dark)');
const onSystem = (f: () => void) => {
  const mq = dark();
  mq.addEventListener('change', f);
  return () => mq.removeEventListener('change', f);
};
export function useThemeName(): ThemeName {
  const theme = useUI((s) => s.theme);
  const system = useSyncExternalStore(onSystem, () => dark().matches);
  return themeFor(theme, system);
}

export function useLooks() {
  const name = useThemeName();
  useEffect(() => {
    document.documentElement.dataset.theme = name;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[name].bar);
  }, [name]);
  const font = useUI((s) => s.font);
  useEffect(() => {
    document.documentElement.dataset.font = font;
  }, [font]);
}
