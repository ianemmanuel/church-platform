"use client";

import { Button } from "@repo/ui/components/button";
import { CircleAlertIcon } from "lucide-react";
import { EmptyState, Page } from "@/components/admin-ui";

export default function ContentError({ reset }: { reset: () => void }) {
  return (
    <Page title="Something went wrong">
      <EmptyState
        icon={<CircleAlertIcon />}
        title="This page could not be loaded"
        action={
          <Button type="button" onClick={reset}>
            Try again
          </Button>
        }
      >
        Nothing was changed.
      </EmptyState>
    </Page>
  );
}
