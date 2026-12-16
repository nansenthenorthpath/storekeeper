const THEMES = ['system', 'light', 'dark'] as const;
const SURFACES = ['glass', 'frosted', 'solid'] as const;

export type Theme = (typeof THEMES)[number];
export type Surface = (typeof SURFACES)[number];
export interface Preferences {
  theme: Theme;
  surface: Surface;
}

export const themes = THEMES;
export const surfaces = SURFACES;

function pick<T extends string>(key: string, allowed: readonly T[]): T {
  const stored = localStorage.getItem(key) as T | null;
  return stored && allowed.includes(stored) ? stored : allowed[0]!;
}

export function readPreferences(): Preferences {
  return { theme: pick('storekeeper.theme', THEMES), surface: pick('storekeeper.surface', SURFACES) };
}

export function savePreferences(preferences: Preferences): void {
  localStorage.setItem('storekeeper.theme', preferences.theme);
  localStorage.setItem('storekeeper.surface', preferences.surface);
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

export function applyPreferences({ theme, surface }: Preferences): void {
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (darkQuery().matches ? 'dark' : 'light') : theme;
  root.dataset.surface = surface;
}

export function watchSystemTheme(onChange: () => void): () => void {
  const query = darkQuery();
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
