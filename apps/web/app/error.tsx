"use client";

import { Button } from "@repo/ui/components/button";
import { CloudOffIcon } from "lucide-react";
import Link from "next/link";
import { MessagePage } from "@/components/page";

/** For any page without an error screen of its own. */
export default function RootError({ retry }: { retry: () => void }) {
  return (
    <MessagePage
      icon={<CloudOffIcon />}
      title="Something went wrong"
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="button" size="lg" onClick={retry}>
            Try again
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/">Go to the home page</Link>
          </Button>
        </div>
      }
    >
      This page could not be shown just now. Nothing you saved has been lost.
    </MessagePage>
  );
}
