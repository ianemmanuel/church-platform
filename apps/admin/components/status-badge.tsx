import type { MessageStatus } from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import {
  ArchiveIcon,
  CircleCheckIcon,
  ClockIcon,
  EyeOffIcon,
  GlobeIcon,
  MessageSquareTextIcon,
  PencilLineIcon,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import { STATUS_LABELS } from "@/lib/content-messages";

const LOOK: Record<
  MessageStatus,
  { icon: LucideIcon; variant: ComponentProps<typeof Badge>["variant"] }
> = {
  DRAFT: { icon: PencilLineIcon, variant: "muted" },
  SUBMITTED: { icon: ClockIcon, variant: "info" },
  CHANGES_REQUESTED: { icon: MessageSquareTextIcon, variant: "warning" },
  APPROVED: { icon: CircleCheckIcon, variant: "gold" },
  PUBLISHED: { icon: GlobeIcon, variant: "success" },
  UNPUBLISHED: { icon: EyeOffIcon, variant: "muted" },
  ARCHIVED: { icon: ArchiveIcon, variant: "muted" },
};

/** Sermons, plans and announcements: always an icon and a word. */
export function StatusBadge({ status }: { status: MessageStatus }) {
  const { icon: Icon, variant } = LOOK[status];
  return (
    <Badge variant={variant}>
      <Icon aria-hidden />
      {STATUS_LABELS[status]}
    </Badge>
  );
}
