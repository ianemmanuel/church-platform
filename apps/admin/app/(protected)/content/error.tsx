"use client";

import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { CircleAlertIcon } from "lucide-react";
import { Page } from "@/components/admin-ui";

export default function ContentError({ retry }: { retry: () => void }) {
  return (
    <Page title="Something went wrong">
      <EmptyState
        icon={<CircleAlertIcon />}
        title="This page could not be loaded"
        action={
          <Button type="button" onClick={retry}>
            Try again
          </Button>
        }
      >
        Nothing was changed.
      </EmptyState>
    </Page>
  );
}
