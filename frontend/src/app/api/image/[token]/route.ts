import { NextRequest, NextResponse } from "next/server";

export const revalidate = 86400;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const baseUrl = (
      process.env.INTERNAL_API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      "http://127.0.0.1:8086"
    ).replace(/\/+$/, "");

    const headers: Record<string, string> = {};
    const secret = process.env.INTERNAL_API_SECRET;
    if (secret) {
      headers["X-Internal-Secret"] = secret;
      headers["X-API-Key"] = secret;
      headers["Authorization"] = `Bearer ${secret}`;
    }

    const upstream = await fetch(
      `${baseUrl}/api/v1/image/${encodeURIComponent(token)}`,
      { method: "GET", headers, next: { revalidate: 86400 } }
    );
    if (!upstream.ok) {
      return new NextResponse("Image not found", {
        status: upstream.status,
        headers: {
          "Cache-Control": "public, max-age=300, s-maxage=300",
        },
      });
    }
    const buffer = await upstream.arrayBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
        // Cache for 1 year in both browser and Vercel Edge CDN
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
        "CDN-Cache-Control": "public, s-maxage=31536000, immutable",
        "Vercel-CDN-Cache-Control": "public, s-maxage=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Image proxy error", { status: 502 });
  }
}