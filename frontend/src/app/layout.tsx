import type { Metadata } from "next";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import Navbar from "@/components/layout/Navbar";
import InteractiveCursor from "@/components/ui/InteractiveCursor";

export const metadata: Metadata = {
  title: "HiOnDrama — Stream K-Drama, C-Drama, Thai & J-Drama in 1080p",
  description:
    "Curated Asian drama streaming platform with segregated K-Drama, C-Drama, Thai/BL, and J-Drama catalogs, MDL ratings, and fast 1080p playback.",
};

const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="min-h-screen bg-[#07080d] text-zinc-100 antialiased selection:bg-rose-500 selection:text-white">
        <InteractiveCursor />
        <Navbar />
        <main>{children}</main>

        {ADS_ENABLED && (
          <div className="mx-auto my-6 max-w-5xl px-4">
            <div id="container-092ebfa886078bafaaf2fcb6c2270f48" />
          </div>
        )}

        <footer className="border-t border-white/10 bg-[#05060a] py-8 text-center text-xs text-zinc-500">
          <p className="font-semibold text-zinc-400">HiOnDrama — 1080p Asian Drama Cinema</p>
          <p className="mt-1">Server-Side BFF Architecture · K-Drama · C-Drama · Thai · J-Drama</p>
          {ADS_ENABLED && (
            <p className="mt-3">
              <a
                href="https://directyp.org/4/af4630093723f20663af0f827e7db8d3"
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-block rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-medium text-rose-300 transition hover:bg-rose-500/20"
              >
                Support HiOnDrama (Sponsored)
              </a>
            </p>
          )}
        </footer>

        {ADS_ENABLED && (
          <>
            {/* Script 1 */}
            <Script
              id="adsterra-script-1"
              src="https://aarems.org/1/a30d954b56dff2312c55f35686355356"
              data-cfasync="false"
              strategy="afterInteractive"
            />
            {/* Script 3 (Native Banner) */}
            <Script
              id="adsterra-script-3"
              src="https://bancadeltempoidea.org/21/092ebfa886078bafaaf2fcb6c2270f48"
              data-cfasync="false"
              async
              strategy="afterInteractive"
            />
          </>
        )}

        <Analytics />
      </body>
    </html>
  );
}