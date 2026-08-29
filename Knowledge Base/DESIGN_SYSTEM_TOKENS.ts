// ============================================================================
// DIGITAL POINT ERP — DESIGN TOKENS ("HUMANIST DEPTH" Rev 2.0)
// Knowledge Base Document 7 of 8   |   Compiled 2026-08-07
// ============================================================================
//
// The Tailwind token source, plus the design doctrine the GPT must apply when
// proposing UI. Full brand rationale lives in DP-SOP-DSN-001 (Document 1).
//
// REV 2.0 "HUMANIST DEPTH" — supersedes the earlier brutalist treatment.
//   * Soft elevation via shadow, not hard 1px borders everywhere.
//   * rounded-xl / rounded-2xl. Sharp 90-degree corners are Rev 1.0.
//   * Warm, muted palette. Avoid harsh saturated primaries.
//   * Typography carries hierarchy; ALL-CAPS is reserved for small labels.
//   * Both light and dark themes are first-class. Never ship one only.
//
// DERIVED-COLOUR RULE (load-bearing). public.profiles has NO `color` column.
// Where a person needs a colour, DERIVE it deterministically from their row
// id so the same person is the same colour on every device and session — do
// not persist a preference, and do not fall back to one flat grey for
// everyone. See components/ExecutiveVault.tsx (AVATAR_TINTS + hashToIndex).
//
// CURRENCY. All monetary values render in Ghanaian Cedi via
// Intl.NumberFormat('en-GH', { currency: 'GHS' }) -> "GH₵0.00". The US
// dollar sign must never appear in this product.
// ============================================================================

import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Dark-theme token registry — each name is a stable reference for an
        // ad-hoc hex value that was previously inlined as a Tailwind
        // arbitrary-value class (e.g. `bg-[#121212]`) across components.
        // Values are unchanged from what was already in use; this is a
        // find-and-name pass only, not a palette redesign.
        bgApp: '#0a0a0a',        // primary dark app-shell background
        bgPanel: '#121212',      // cards, drawers, banners, modals
        bgSurface: '#161616',    // comment bubbles, secondary surfaces
        bgInput: '#1a1a1a',      // inputs, pills, hover surfaces
        bgActive: '#1e1e1e',     // active chat row / message bubble
        bgTabActive: '#2a2a2a',  // active tab background
        bgSidebar: '#0f0f0f',    // sidebar shell background
        bgModal: '#0f0f10',      // Armory "New Asset" modal background
        bgMessages: '#0f0f11',   // Messages view shell + thread header
        bgDropzone: '#111111',   // Armory drag-and-drop well
        bgLoginCard: '#161618',  // login card background
        bgLoginInput: '#09090b', // login input background
        bgOffWhite: '#E4E4E2',   // light-mode industrial-concrete surface (was #fcfcfc near-white)
      },
    },
  },
  plugins: [],
};
export default config;
