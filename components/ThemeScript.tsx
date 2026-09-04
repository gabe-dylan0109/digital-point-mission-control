import { THEME_BOOTSTRAP_SCRIPT } from '../lib/theme';

/**
 * Synchronous blocking bootstrap. Rendered as the first child of `<head>`
 * with no async/defer so localStorage is applied to `<html>` before `<body>`
 * parses — no FOUC, no React involvement.
 */
export default function ThemeScript() {
  return (
    <script
      dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
    />
  );
}
