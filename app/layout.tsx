import type { Metadata } from "next";
import { cookies } from "next/headers";
import PresenceProvider from "../components/providers/PresenceProvider";
import ThemeScript from "../components/ThemeScript";
import { THEME_STORAGE_KEY } from "../lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Digital Point — Mission Control",
  description: "Enterprise ERP operations platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const theme = cookies().get(THEME_STORAGE_KEY)?.value;
  const isDark = theme !== "light";

  return (
    <html lang="en" className={isDark ? "dark" : undefined} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="antialiased">
        <PresenceProvider>{children}</PresenceProvider>
      </body>
    </html>
  );
}
