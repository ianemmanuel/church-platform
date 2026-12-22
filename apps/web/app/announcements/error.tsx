"use client";

import { SectionError } from "@/components/section-error";

export default function AnnouncementsError({ reset }: { reset: () => void }) {
  return (
    <SectionError
      title="Announcements are unavailable"
      what="the announcements"
      reset={reset}
    />
  );
}
