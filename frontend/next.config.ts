import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "http", hostname: "127.0.0.1", port: "8086" },
      { protocol: "http", hostname: "localhost", port: "8086" },
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "**.onrender.com" },
    ],
  },
};

export default nextConfig;