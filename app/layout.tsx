import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Echec Pro",
  description: "Plateforme d'echecs moderne avec IA Stockfish, analyse et ELO persistant.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico" }
    ]
  }
};

// Root layout for the chess platform.
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className="dark">
      <body>{children}</body>
    </html>
  );
}
