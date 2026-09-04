import type { Metadata } from "next";
import PresenceProvider from "../components/providers/PresenceProvider";
import ThemeScript from "../components/ThemeScript";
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
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="antialiased">
        <PresenceProvider>{children}</PresenceProvider>
      </body>
    </html>
  );
}
