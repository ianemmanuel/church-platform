import { Button } from "@repo/ui/components/button";
import { linkClass } from "@repo/ui/components/links";
import { BookXIcon } from "lucide-react";
import Link from "next/link";
import { MessagePage } from "@/components/page";

export default function PlanNotFound() {
  return (
    <MessagePage
      icon={<BookXIcon />}
      title="Reading plan not found"
      action={
        <Button asChild size="lg">
          <Link href="/plans">All reading plans</Link>
        </Button>
      }
    >
      It may no longer be listed. If you had started it, it is still in{" "}
      <Link href="/account" className={linkClass}>
        your account
      </Link>
      .
    </MessagePage>
  );
}
