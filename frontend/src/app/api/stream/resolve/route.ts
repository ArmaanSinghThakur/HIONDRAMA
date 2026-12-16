import { NextResponse, type NextRequest } from "next/server";
import { resolveStreamsServer } from "@/lib/server-api";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const tmdbId = Number(searchParams.get("tmdbId") || "0");
  const season = Math.max(1, Number(searchParams.get("season") || "1"));
  const episode = Math.max(1, Number(searchParams.get("episode") || "1"));
  const subLang = (searchParams.get("subLang") || "en").trim().slice(0, 5);

  if (!tmdbId || Number.isNaN(tmdbId)) {
    return NextResponse.json({ error: "Valid tmdbId is required" }, { status: 400 });
  }

  try {
    const payload = await resolveStreamsServer(tmdbId, season, episode, subLang);
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to resolve episode streams" },
      { status: 502 }
    );
  }
}