import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { listAnnouncements, listPlans, listSermons } from "@/lib/content";
import { siteUrl } from "@/lib/seo";

/** Only what the public API serves: published sermons, plans and news. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = siteUrl();
  if (base === null) return [];
  const url = (path: string) => new URL(path, base).toString();

  async function every<T>(
    load: (
      page: number,
    ) => Promise<{ items: T[]; total: number; pageSize: number }>,
  ): Promise<T[]> {
    const all: T[] = [];
    // A sitemap holds 50,000 addresses; this stays well inside that.
    for (let page = 1; page <= 500; page += 1) {
      const result = await load(page);
      all.push(...result.items);
      if (result.items.length === 0 || page * result.pageSize >= result.total) {
        break;
      }
    }
    return all;
  }

  const [sermons, plans, announcements] = await Promise.all([
    every((page) => listSermons({ page })),
    every((page) => listPlans(page)),
    every((page) => listAnnouncements(page)),
  ]);

  return [
    ...["/", "/sermons", "/plans", "/announcements", "/about", "/privacy"].map(
      (path) => ({ url: url(path) }),
    ),
    ...sermons.map((s) => ({
      url: url(`/sermons/${s.slug}`),
      lastModified: s.publishedAt,
    })),
    ...plans.map((p) => ({ url: url(`/plans/${p.slug}`) })),
    ...announcements.map((a) => ({ url: url(`/announcements/${a.slug}`) })),
  ];
}
