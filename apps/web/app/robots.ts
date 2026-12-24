import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { absoluteUrl } from "@/lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  // Read the configured origin when serving, not when building.
  await connection();
  const sitemap = absoluteUrl("/sitemap.xml");
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Personal pages. Signing in is what protects them, not this file.
      disallow: ["/account", "/sign-in", "/sign-up"],
    },
    ...(sitemap === null ? {} : { sitemap }),
  };
}
