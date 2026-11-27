import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HOT OR NOT · RMKEC | The Campus Duel Arena",
  description: "Facemash-style campus ranking for R.M.K.E.C. Girls judge anonymously, Elo ranks the boys.",
  manifest: "/manifest.json",
  // Generated from hotornot-favicon.jpg (512x512 source) via scripts/make-icons.ps1.
  // favicon.ico is a real multi-resolution file (16/32/48 embedded PNGs), so a
  // bare /favicon.ico request resolves instead of 404ing.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#E4262B",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen bg-cream text-ink bg-halftone selection:bg-lime selection:text-ink font-body">
        {children}
      </body>
    </html>
  );
}
