"use client";

import { SectionError } from "@/components/section-error";

export default function PlansError({ reset }: { reset: () => void }) {
  return (
    <SectionError
      title="Reading plans are unavailable"
      what="the reading plans"
      reset={reset}
    />
  );
}
