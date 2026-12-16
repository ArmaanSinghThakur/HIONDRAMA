import type { NextRequest } from "next/server";
import { proxyFastApiBinary } from "@/lib/server-api";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  return proxyFastApiBinary(
    `/api/v1/image/${encodeURIComponent(token)}`,
    request.headers,
    "public, max-age=86400, immutable"
  );
}