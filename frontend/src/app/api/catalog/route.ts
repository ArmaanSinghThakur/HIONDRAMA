import { NextResponse, type NextRequest } from "next/server";
import { getCategoryCatalogServer, searchCatalogServer } from "@/lib/server-api";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
  "CDN-Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
  "Vercel-CDN-Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const category = (searchParams.get("category") || "").trim();
  const page = Math.max(1, Number(searchParams.get("page") || "1"));

  try {
    if (q) {
      const items = await searchCatalogServer(q, page);
      return NextResponse.json({ items }, { headers: CACHE_HEADERS });
    }
    if (category) {
      const rail = await getCategoryCatalogServer(category, page);
      return NextResponse.json(rail, { headers: CACHE_HEADERS });
    }
    return NextResponse.json({ error: "Provide q or category query param" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Catalog request failed" }, { status: 502, headers: { "Cache-Control": "public, s-maxage=60" } });
  }
}