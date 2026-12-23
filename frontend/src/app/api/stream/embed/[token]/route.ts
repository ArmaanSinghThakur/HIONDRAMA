import { NextResponse, type NextRequest } from "next/server";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const { searchParams } = new URL(request.url);
  const startAt = Number(searchParams.get("startAt") || "0");

  const baseUrl = (process.env.FASTAPI_INTERNAL_URL || "http://127.0.0.1:8086")
    .replace("http://localhost:", "http://127.0.0.1:")
    .replace(/\/+$/, "");

  const upstream = await fetch(
    `${baseUrl}/api/v1/stream/embed/${encodeURIComponent(token)}`,
    {
      redirect: "manual",
      next: { revalidate: 21600 },
      headers: { Connection: "close" },
    }
  );

  let location = upstream.headers.get("location");
  if (!location) {
    return NextResponse.json({ error: "Invalid or expired embed token" }, { status: 403 });
  }

  if (startAt > 15) {
    try {
      const targetUrl = new URL(location);
      if (targetUrl.hostname.includes("vidlink.pro")) {
        targetUrl.searchParams.set("startAt", String(Math.floor(startAt)));
      } else if (targetUrl.hostname.includes("videasy.net")) {
        targetUrl.searchParams.set("progress", String(Math.floor(startAt)));
      }
      location = targetUrl.toString();
    } catch {}
  }

  return NextResponse.redirect(location, {
    status: 307,
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      "Referrer-Policy": "origin",
      "Permissions-Policy": "fullscreen=*, autoplay=*, picture-in-picture=*, encrypted-media=*",
    },
  });
}