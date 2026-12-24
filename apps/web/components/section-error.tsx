"use client";

import { Button } from "@repo/ui/components/button";
import { CloudOffIcon } from "lucide-react";
import { MessagePage } from "@/components/page";

export function SectionError({
  title,
  what,
  retry,
}: {
  title: string;
  what: string;
  retry: () => void;
}) {
  return (
    <MessagePage
      icon={<CloudOffIcon />}
      title={title}
      action={
        <Button type="button" size="lg" onClick={retry}>
          Try again
        </Button>
      }
    >
      We could not load {what} just now. Please try again in a moment.
    </MessagePage>
  );
}
