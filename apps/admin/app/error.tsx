"use client";

import { Button } from "@repo/ui/components/button";
import { CircleAlertIcon } from "lucide-react";
import { MessageScreen } from "@/components/message-screen";

/** For any page without an error screen of its own. */
export default function RootError({ retry }: { retry: () => void }) {
  return (
    <MessageScreen
      icon={<CircleAlertIcon />}
      title="Something went wrong"
      action={
        <Button type="button" onClick={retry}>
          Try again
        </Button>
      }
    >
      This page could not be shown just now. If you were saving something, check
      that it was saved before you repeat it.
    </MessageScreen>
  );
}
