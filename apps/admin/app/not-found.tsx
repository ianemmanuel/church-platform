import { Button } from "@repo/ui/components/button";
import { FileQuestionMarkIcon } from "lucide-react";
import Link from "next/link";
import { MessageScreen } from "@/components/message-screen";

export default function NotFound() {
  return (
    <MessageScreen
      icon={<FileQuestionMarkIcon />}
      title="Page not found"
      action={
        <Button asChild>
          <Link href="/">Back to the overview</Link>
        </Button>
      }
    >
      It may have been removed, or the link may be wrong.
    </MessageScreen>
  );
}
