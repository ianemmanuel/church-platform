import { Button } from "@repo/ui/components/button";
import { BookXIcon } from "lucide-react";
import Link from "next/link";
import { MessagePage } from "@/components/page";

export default function SermonNotFound() {
  return (
    <MessagePage
      icon={<BookXIcon />}
      title="Sermon not found"
      action={
        <Button asChild size="lg">
          <Link href="/sermons">Browse all sermons</Link>
        </Button>
      }
    >
      This sermon does not exist or is not published.
    </MessagePage>
  );
}
