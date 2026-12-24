import { Button } from "@repo/ui/components/button";
import { CompassIcon } from "lucide-react";
import Link from "next/link";
import { MessagePage } from "@/components/page";

export default function NotFound() {
  return (
    <MessagePage
      icon={<CompassIcon />}
      title="Page not found"
      action={
        <Button asChild size="lg">
          <Link href="/">Go to the home page</Link>
        </Button>
      }
    >
      The address may be mistyped, or the page may have been removed.
    </MessagePage>
  );
}
