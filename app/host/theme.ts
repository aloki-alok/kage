import { readPref, usePref, writePref } from './prefs.ts';

export type Theme = 'system' | 'light' | 'dark';

const THEME_KEY = 'kage.theme';

const themeOf = (saved: string | undefined): Theme => saved === 'light' || saved === 'dark' ? saved : 'system';
export const savedTheme = () => themeOf(readPref(THEME_KEY));
export const useTheme = () => themeOf(usePref(THEME_KEY));

export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function chooseTheme(theme: Theme): void {
  writePref(THEME_KEY, theme);
  const swap = () => applyTheme(theme);
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap);
  else swap();
}
