"use client";

import { SectionError } from "@/components/section-error";

export default function SermonsError({ reset }: { reset: () => void }) {
  return (
    <SectionError
      title="Sermons are unavailable"
      what="the sermons"
      reset={reset}
    />
  );
}
