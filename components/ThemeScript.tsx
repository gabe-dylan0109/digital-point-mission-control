import { THEME_BOOTSTRAP_SCRIPT } from '../lib/theme';

/**
 * Inline blocking script. Placed in `<head>` so localStorage is applied
 * to `<html>` before first paint — no FOUC, no React involvement.
 */
export default function ThemeScript() {
  return (
    <script
      dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
    />
  );
}
