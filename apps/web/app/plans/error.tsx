"use client";

import { SectionError } from "@/components/section-error";

export default function PlansError({ retry }: { retry: () => void }) {
  return (
    <SectionError
      title="Reading plans are unavailable"
      what="the reading plans"
      retry={retry}
    />
  );
}
