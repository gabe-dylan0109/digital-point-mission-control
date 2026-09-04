export const THEME_STORAGE_KEY = 'theme';
export type ThemeName = 'light' | 'dark';

/** SSR and first React paint default — must match `<html className="dark">`. */
export const DEFAULT_THEME: ThemeName = 'dark';

export function readStoredTheme(): ThemeName | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
    return null;
  } catch {
    // Safari private / quota — treat as unset.
    return null;
  }
}

export function writeStoredTheme(theme: ThemeName): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Persistence is a convenience; the in-memory toggle still works.
  }
}

export function applyThemeClass(isDark: boolean): void {
  document.documentElement.classList.toggle('dark', isDark);
}

/**
 * Blocking bootstrap. Must stay a string so it can run in `<head>` before
 * React hydrates. Key and values are identical to THEME_STORAGE_KEY.
 */
export const THEME_BOOTSTRAP_SCRIPT =
  `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');` +
  `if(t==='light')document.documentElement.classList.remove('dark');` +
  `else document.documentElement.classList.add('dark');}catch(e){}})();`;
