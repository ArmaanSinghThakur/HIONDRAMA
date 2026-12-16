import "server-only";
import type { CategoryRail, DramaCard, DramaDetail, HomeFeedResponse, StreamResolveResponse } from "./types";

function getBackendConfig() {
  const baseUrl = (process.env.FASTAPI_INTERNAL_URL || "http://127.0.0.1:8086")
    .replace("http://localhost:", "http://127.0.0.1:")
    .replace(/\/+$/, "");
  const secret = (process.env.INTERNAL_API_SECRET || "").trim();
  return { baseUrl, secret };
}

async function fetchBackendWithRetry(
  url: string,
  init: RequestInit & { next?: { revalidate?: number } },
  attempts = 3
): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, {
        ...init,
        headers: {
          Connection: "close",
          ...(init.headers || {}),
        },
        signal: AbortSignal.timeout(18000),
      });
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      }
    }
  }
  throw lastError;
}

export async function fetchFastApiJson<T>(path: string, revalidateSeconds = 300): Promise<T> {
  const { baseUrl, secret } = getBackendConfig();
  if (!secret) {
    throw new Error("INTERNAL_API_SECRET is empty in frontend/.env.local — restart `npm run dev`");
  }

  const res = await fetchBackendWithRetry(
    `${baseUrl}${path}`,
    {
      headers: {
        "X-Internal-Secret": secret,
        Accept: "application/json",
      },
      next: { revalidate: revalidateSeconds },
    },
    3
  );

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`FastAPI ${res.status} on ${path}: ${detail.slice(0, 220)}`);
  }
  return res.json() as Promise<T>;
}

export async function proxyFastApiBinary(
  path: string,
  incomingHeaders?: Headers,
  fallbackCacheControl = "public, max-age=600"
): Promise<Response> {
  const { baseUrl, secret } = getBackendConfig();
  const forwardHeaders: Record<string, string> = {
    "X-Internal-Secret": secret,
  };

  const range = incomingHeaders?.get("range");
  if (range) {
    forwardHeaders["Range"] = range;
  }

  const upstream = await fetchBackendWithRetry(
    `${baseUrl}${path}`,
    {
      headers: forwardHeaders,
      cache: "no-store",
    },
    2
  );

  const outHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  const contentLength = upstream.headers.get("content-length");
  const contentDisposition = upstream.headers.get("content-disposition");
  const cacheControl = upstream.headers.get("cache-control") || fallbackCacheControl;

  if (contentType) outHeaders.set("Content-Type", contentType);
  if (contentLength) outHeaders.set("Content-Length", contentLength);
  if (contentDisposition) outHeaders.set("Content-Disposition", contentDisposition);
  outHeaders.set("Cache-Control", cacheControl);

  return new Response(upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });
}

export async function getHomeFeedServer(): Promise<HomeFeedResponse> {
  return fetchFastApiJson<HomeFeedResponse>("/api/v1/catalog/home", 300);
}

export async function getCategoryFeedServer(
  slug: string,
  page = 1,
  country?: string
): Promise<CategoryRail> {
  const countryQs =
    country && country !== "ALL" ? `&country=${encodeURIComponent(country)}` : "";
  return fetchFastApiJson<CategoryRail>(
    `/api/v1/catalog/category/${encodeURIComponent(slug)}?page=${page}${countryQs}`,
    300
  );
}

export async function searchDramasServer(query: string, page = 1): Promise<DramaCard[]> {
  return fetchFastApiJson<DramaCard[]>(
    `/api/v1/catalog/search?q=${encodeURIComponent(query)}&page=${page}`,
    120
  );
}

export async function getDramaDetailServer(tmdbId: number, season = 1): Promise<DramaDetail> {
  return fetchFastApiJson<DramaDetail>(`/api/v1/drama/${tmdbId}?season=${season}`, 300);
}

export async function resolveStreamsServer(
  tmdbId: number,
  season = 1,
  episode = 1,
  subLang = "en"
): Promise<StreamResolveResponse> {
  const { baseUrl, secret } = getBackendConfig();
  if (!secret) {
    throw new Error("INTERNAL_API_SECRET is missing in frontend/.env.local — restart Next.js dev server");
  }

  const res = await fetchBackendWithRetry(
    `${baseUrl}/api/v1/stream/resolve/${tmdbId}?season=${season}&episode=${episode}&sub_lang=${encodeURIComponent(subLang)}`,
    {
      headers: { "X-Internal-Secret": secret, Accept: "application/json" },
      cache: "no-store",
    },
    3
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`FastAPI resolver HTTP ${res.status}: ${detail.slice(0, 220)}`);
  }
  return res.json() as Promise<StreamResolveResponse>;
}