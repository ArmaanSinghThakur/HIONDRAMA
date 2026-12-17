import type { Metadata } from "next";
import "./globals.css";
import Navbar from "@/components/layout/Navbar";
import InteractiveCursor from "@/components/ui/InteractiveCursor";
import { Analytics } from "@vercel/analytics/next";

export const metadata: Metadata = {
  title: "HiOnDrama — Stream K-Drama, C-Drama, Thai & J-Drama in 1080p",
  description:
    "Curated Asian drama streaming platform with segregated K-Drama, C-Drama, Thai/BL, and J-Drama catalogs, MDL ratings, and fast 1080p playback.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="min-h-screen bg-[#07080d] text-zinc-100 antialiased selection:bg-rose-500 selection:text-white">
        <InteractiveCursor />
        <Navbar />
        <main>{children}</main>
        <footer className="border-t border-white/10 bg-[#05060a] py-8 text-center text-xs text-zinc-500">
          <p className="font-semibold text-zinc-400">HiOnDrama — 1080p Asian Drama Cinema</p>
          <p className="mt-1">Server-Side BFF Architecture · K-Drama · C-Drama · Thai · J-Drama</p>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}