import "server-only";

function resolveBackendBaseUrl(): string {
  // On Vercel, prefer explicit BACKEND_URL if HTTPS, otherwise use public production domain
  const explicit = (process.env.BACKEND_URL || "").trim().replace(/\/+$/, "");
  if (explicit && explicit.startsWith("https://")) {
    return explicit;
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/+$/, "")}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/+$/, "")}`;
  }
  if (explicit) {
    return explicit;
  }
  return "http://hiondrama-backend:8086";
}

export async function backendFetch(path: string, init?: RequestInit): Promise<Response> {
  const baseUrl = resolveBackendBaseUrl();
  const secret = process.env.INTERNAL_API_SECRET || "";
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  const headers = new Headers(init?.headers || {});
  if (secret) {
    headers.set("X-Internal-Secret", secret);
  }
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers.set("x-vercel-protection-bypass", process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
  }

  return fetch(url, {
    ...init,
    headers,
    next: { revalidate: 21600 },
  });
}