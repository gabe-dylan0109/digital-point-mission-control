import type { Metadata } from "next";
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
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
