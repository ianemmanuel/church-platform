"use client";

import { SectionError } from "@/components/section-error";

export default function SermonsError({ retry }: { retry: () => void }) {
  return (
    <SectionError
      title="Sermons are unavailable"
      what="the sermons"
      retry={retry}
    />
  );
}
