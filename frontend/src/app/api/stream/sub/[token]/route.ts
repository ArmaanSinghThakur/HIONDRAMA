import { NextResponse, type NextRequest } from "next/server";
import { getApiBaseUrl } from "@/lib/server-api";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
  const search = request.nextUrl.search || "";
  const upstreamUrl = `${baseUrl}/api/v1/stream/sub/${encodeURIComponent(token)}${search}`;

  try {
    const res = await fetch(upstreamUrl, { next: { revalidate: 21600 } });
    if (!res.ok) {
      return new NextResponse("Subtitle not found", { status: res.status });
    }
    const body = await res.arrayBuffer();
    const contentType = res.headers.get("content-type") || "text/vtt; charset=utf-8";
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return new NextResponse("Upstream subtitle proxy failed", { status: 502 });
  }
}