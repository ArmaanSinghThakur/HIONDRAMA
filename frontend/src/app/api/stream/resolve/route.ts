import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tmdbId = searchParams.get("tmdb_id") ?? searchParams.get("tmdbId");
    if (!tmdbId) {
      return NextResponse.json({ detail: "Missing tmdb_id" }, { status: 400 });
    }
    const season = searchParams.get("season") ?? "1";
    const episode = searchParams.get("episode") ?? "1";
    const subLang = searchParams.get("sub_lang") ?? "en";

    const baseUrl = (
      process.env.INTERNAL_API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      "http://127.0.0.1:8086"
    ).replace(/\/+$/, "");

    const headers: Record<string, string> = { Accept: "application/json" };
    const secret = process.env.INTERNAL_API_SECRET;
    if (secret) {
      headers["X-Internal-Secret"] = secret;
      headers["X-API-Key"] = secret;
      headers["Authorization"] = `Bearer ${secret}`;
    }

    const url = `${baseUrl}/api/v1/stream/resolve/${encodeURIComponent(
      tmdbId
    )}?season=${encodeURIComponent(season)}&episode=${encodeURIComponent(
      episode
    )}&sub_lang=${encodeURIComponent(subLang)}`;

    const upstream = await fetch(url, { method: "GET", headers, next: { revalidate: 21600 } });
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { detail: err instanceof Error ? err.message : "Stream proxy error" },
      { status: 502 }
    );
  }
}