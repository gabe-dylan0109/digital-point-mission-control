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
  // @tailwindcss/typography supplies the `prose` classes used by the SOP
  // markdown renderer (components/KnowledgeVault.tsx). Without this plugin
  // registered, `prose prose-invert` are simply unknown class names that
  // Tailwind emits nothing for — the markup would render unstyled with no
  // build error to indicate why.
  plugins: [require('@tailwindcss/typography')],
};
export default config;
