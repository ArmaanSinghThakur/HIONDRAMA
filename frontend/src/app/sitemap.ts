import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://hiondrama.com";
  const now = new Date();

  return [
    { url: baseUrl, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/kdrama`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/cdrama`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/thai`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${baseUrl}/jdrama`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
  ];
}