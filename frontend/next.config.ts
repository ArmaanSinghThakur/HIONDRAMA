import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const cspHeader = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self' data:",
  "frame-src 'self' https://vidlink.pro https://*.vidlink.pro https://player.videasy.net https://*.videasy.net https://vidsrc.su https://*.vidsrc.su https://vidsrc.pro https://*.vidsrc.pro https://vidsrcme.ru https://*.vidsrcme.ru https://vidsrc.icu https://*.vidsrc.icu https://vidsrc-embed.ru https://*.vidsrc-embed.ru https://vidsrc.net https://*.vidsrc.net https://vidsrc.xyz https://*.vidsrc.xyz https://cloudnestra.com https://*.cloudnestra.com https://2embed.cc https://*.2embed.cc",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: cspHeader },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "origin" },
          {
            key: "Permissions-Policy",
            value: "fullscreen=*, picture-in-picture=*, autoplay=*, encrypted-media=*, camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;