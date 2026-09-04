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

const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function persistThemeCookie(theme: ThemeName): void {
  try {
    document.cookie =
      `${THEME_STORAGE_KEY}=${theme}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;
  } catch {
    // Cookie write is best-effort; localStorage remains the client store.
  }
}

export function writeStoredTheme(theme: ThemeName): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Persistence is a convenience; the in-memory toggle still works.
  }
  persistThemeCookie(theme);
}

export function applyThemeClass(isDark: boolean): void {
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
}

/**
 * Blocking bootstrap. Must stay a string so it can run in `<head>` before
 * React hydrates. Key and values are identical to THEME_STORAGE_KEY.
 */
export const THEME_BOOTSTRAP_SCRIPT =
  `(function(){try{var k='${THEME_STORAGE_KEY}';var t=localStorage.getItem(k);` +
  `var d=t!=='light';var el=document.documentElement;` +
  `if(d)el.classList.add('dark');else el.classList.remove('dark');` +
  `el.style.colorScheme=d?'dark':'light';` +
  `document.cookie=k+'='+(d?'dark':'light')+'; path=/; max-age=31536000; SameSite=Lax';` +
  `}catch(e){}})();`;
