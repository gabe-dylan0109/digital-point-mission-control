/**
 * URL scheme allow-list — DP-FIND-57.
 *
 * Deliberately a plain module, NOT a 'use server' file: it is imported by both
 * Server Actions (write-path validation) and Client Components (render-path
 * guard), and an export from a 'use server' module becomes a network-callable
 * Server Action rather than a value.
 *
 * ── WHAT THE ACTUAL VECTOR IS ───────────────────────────────────────────────
 * The audit described an iframe clickjacking risk. There are NO iframes in
 * this codebase (verified by exhaustive search), so no sandbox attribute has
 * anywhere to live. The live vector is narrower and more immediate:
 * operator-supplied URLs from the Armory "Add Asset" form are rendered
 * straight into `href`, and `href="javascript:…"` executes on click in the
 * app's own origin — stored XSS with no iframe involved.
 *
 * ── ALLOW-LIST, NOT DENY-LIST ───────────────────────────────────────────────
 * Only `https:` is permitted. A blocklist of `javascript:`/`data:` would be
 * bypassable by casing (`JaVaScRiPt:`), control characters
 * (`java\tscript:`), or encoding — all of which browsers normalise but a
 * naive string test does not. Anything that is not provably https is refused.
 *
 * Parsing with the URL constructor rather than a regex is the point: it
 * normalises escapes and whitespace the same way the browser does, so the
 * scheme this code checks is the scheme the browser will act on.
 */

/** The only scheme permitted for stored/rendered external links. */
const ALLOWED_PROTOCOL = 'https:';

/**
 * True when `value` is a well-formed absolute https URL.
 *
 * Relative paths return false: a stored external link must be absolute, and
 * treating a relative value as safe would let `//evil.tld` through as a
 * protocol-relative URL.
 */
export function isSafeExternalUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    // Throws on anything without a parseable absolute scheme, which is the
    // desired outcome for 'javascript:alert(1)' written without a host.
    return new URL(trimmed).protocol === ALLOWED_PROTOCOL;
  } catch {
    return false;
  }
}

/**
 * Render guard. Returns the URL when safe, otherwise `undefined` so the
 * caller can omit `href` entirely.
 *
 * Callers must NOT fall back to '#': an anchor with a dead href still looks
 * actionable. Omitting href renders a non-link, which is the honest state for
 * a value that was refused.
 */
export function safeHref(value: string | null | undefined): string | undefined {
  return isSafeExternalUrl(value) ? value!.trim() : undefined;
}

/**
 * Write-path validator. Returns the normalised URL, `null` for a legitimately
 * empty value, or an error for anything refused.
 *
 * Empty is distinguished from invalid on purpose — "no link attached" is a
 * valid asset state, whereas a supplied-but-refused URL must fail loudly
 * rather than being silently coerced to null, which would hide the attempt.
 */
export function validateExternalUrl(
  value: string | null | undefined
): { url: string | null } | { error: string } {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return { url: null };
  if (!isSafeExternalUrl(trimmed)) {
    return {
      error: 'Links must be absolute https:// URLs. http, javascript:, data: and relative paths are rejected.',
    };
  }
  return { url: trimmed };
}
