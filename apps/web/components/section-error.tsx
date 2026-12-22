"use client";

import { Button } from "@repo/ui/components/button";
import { CloudOffIcon } from "lucide-react";
import { MessagePage } from "@/components/page";

export function SectionError({
  title,
  what,
  reset,
}: {
  title: string;
  what: string;
  reset: () => void;
}) {
  return (
    <MessagePage
      icon={<CloudOffIcon />}
      title={title}
      action={
        <Button type="button" size="lg" onClick={reset}>
          Try again
        </Button>
      }
    >
      We could not load {what} just now. Please try again in a moment.
    </MessagePage>
  );
}
