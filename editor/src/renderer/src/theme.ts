import { useCallback, useEffect, useState } from 'react';

/**
 * Visual mode. Pure chrome: nothing in the project or the game depends on it.
 * Each theme is one stylesheet scoped to <html data-theme>, and each has a
 * light and a dark shade (<html data-shade="dark">). Both choices live in
 * localStorage.
 *
 *   95        silver and navy desktop (styles.css), dark: Storm
 *   xp        Luna bones, Frutiger Eco skin (theme-xp.css), dark: Dusk
 *   linux     CDE/Motif by way of Slackware (theme-linux.css), dark: Charcoal
 *   nintendo  retro hardware in pastel (theme-nintendo.css), light: Pastel, dark: Dracula Soft
 *   ps4       XMB-style waves and thin glass (theme-ps4.css), light: Light Owl, dark: Night Owl
 */
export type Theme = '95' | 'xp' | 'linux' | 'nintendo' | 'ps4';
export type Shade = 'light' | 'dark';

export const THEME_INFO: { id: Theme; label: string; short: string; light: string; dark: string }[] = [
  { id: '95', label: 'Akimbo 95', short: '95', light: 'Standard', dark: 'Storm' },
  { id: 'xp', label: 'Akimbo XP', short: 'XP', light: 'Meadow', dark: 'Dusk' },
  { id: 'linux', label: 'Akimbo Linux', short: 'Linux', light: 'Sand', dark: 'Charcoal' },
  { id: 'nintendo', label: 'Nintendo', short: 'Nintendo', light: 'Pastel', dark: 'Dracula Soft' },
  { id: 'ps4', label: 'PS4', short: 'PS4', light: 'Light Owl', dark: 'Night Owl' },
];
const THEMES = THEME_INFO.map((t) => t.id);

const KEY = 'akimbo.theme';
const SHADE_KEY = 'akimbo.shade';
const EVENT = 'akimbo-theme';

export function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY) as Theme | null;
    return saved && THEMES.includes(saved) ? saved : '95';
  } catch {
    return '95';
  }
}

export function getShade(): Shade {
  try {
    return localStorage.getItem(SHADE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme, shade: Shade = getShade()): void {
  const html = document.documentElement;
  html.dataset.theme = theme;
  if (shade === 'dark') html.dataset.shade = 'dark';
  else delete html.dataset.shade;
}

export function setShade(shade: Shade): void {
  try {
    localStorage.setItem(SHADE_KEY, shade);
  } catch {
    /* as for the theme */
  }
  applyTheme(getTheme(), shade);
  window.dispatchEvent(new Event(EVENT));
}

export function useShade(): [Shade, (s: Shade) => void] {
  const [shade, set] = useState<Shade>(getShade);
  useEffect(() => {
    const sync = () => set(getShade());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return [shade, useCallback((s: Shade) => setShade(s), [])];
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* storage can be unavailable; the switch still works for this session */
  }
  applyTheme(theme);
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, set] = useState<Theme>(getTheme);
  useEffect(() => {
    const sync = () => set(getTheme());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return [theme, useCallback((t: Theme) => setTheme(t), [])];
}
