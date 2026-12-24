import { readPref, writePref } from './prefs.ts';

export type Theme = 'system' | 'light' | 'dark';

const THEME_KEY = 'kage.theme';

const themeOf = (saved: string | undefined): Theme => saved === 'light' || saved === 'dark' ? saved : 'system';
export const savedTheme = () => themeOf(readPref(THEME_KEY));

const PAGE = { light: '#ffffff', dark: '#161719' };

function tintBrowser(theme: Theme) {
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) meta.content = PAGE[theme === 'system' ? (meta.media.includes('dark') ? 'dark' : 'light') : theme];
}

export function applyTheme(theme: Theme): void {
  tintBrowser(theme);
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function chooseTheme(theme: Theme): void {
  writePref(THEME_KEY, theme);
  const swap = () => applyTheme(theme);
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap);
  else swap();
}
