"use client";

import { useEffect, useRef } from "react";
import { requiredSeconds, visitorId } from "@/lib/engagement";

function send(slug: string, kind: "VIEW" | "READ"): void {
  const api = process.env["NEXT_PUBLIC_API_URL"];
  if (!api) return;
  try {
    const id = visitorId(
      window.localStorage,
      new Date().toISOString().slice(0, 10),
      () => crypto.randomUUID(),
    );
    // No token and no cookies: never associated with an account.
    void fetch(
      `${api.replace(/\/+$/, "")}/v1/content/messages/${slug}/engagement`,
      {
        method: "POST",
        credentials: "omit",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, visitorId: id }),
      },
    ).catch(() => undefined);
  } catch {
    // Storage or crypto unavailable: counting is simply skipped.
  }
}

/**
 * Placed where the sermon text ends. Records a view, and a read once the text
 * has been visible long enough AND its end has been reached.
 */
export function EngagementTracker({
  slug,
  readingMinutes,
}: {
  slug: string;
  readingMinutes: number;
}) {
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let seconds = 0;
    let reachedEnd = false;
    let viewed = false;
    let read = false;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) reachedEnd = true;
    });
    if (end.current) observer.observe(end.current);

    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (!viewed) {
        viewed = true;
        send(slug, "VIEW");
      }
      seconds += 1;
      if (!read && reachedEnd && seconds >= requiredSeconds(readingMinutes)) {
        read = true;
        send(slug, "READ");
      }
    };
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
    };
  }, [slug, readingMinutes]);

  return <div ref={end} aria-hidden />;
}
