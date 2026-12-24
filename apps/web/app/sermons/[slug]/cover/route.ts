/**
 * A lasting address for a published sermon's cover, for link previews. The
 * signed storage URL expires after a few hours; this redirects to a current
 * one. Only what the public API serves can be reached, and storage stays
 * private.
 */
import { getSermon } from "@/lib/content";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const sermon = await getSermon((await params).slug).catch(() => undefined);
  if (sermon === undefined) return new Response(null, { status: 503 });
  if (sermon?.cover == null) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { Location: sermon.cover.url, "Cache-Control": "no-store" },
  });
}
