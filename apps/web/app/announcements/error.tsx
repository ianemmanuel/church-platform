"use client";

import { SectionError } from "@/components/section-error";

export default function AnnouncementsError({ retry }: { retry: () => void }) {
  return (
    <SectionError
      title="Announcements are unavailable"
      what="the announcements"
      retry={retry}
    />
  );
}
