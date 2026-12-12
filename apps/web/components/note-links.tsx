import type { NotePlanLink, NoteSermonLink } from "@repo/types";
import Link from "next/link";

export function NoteLinks({
  sermon,
  plan,
}: {
  sermon: NoteSermonLink | null;
  plan: NotePlanLink | null;
}) {
  if (sermon === null && plan === null) return null;
  return (
    <ul className="space-y-1 text-sm">
      {sermon !== null && (
        <li>
          Sermon:{" "}
          {sermon.available ? (
            <Link href={`/sermons/${sermon.slug}`} className="underline">
              {sermon.title}
            </Link>
          ) : (
            <span className="text-muted-foreground">no longer available</span>
          )}
        </li>
      )}
      {plan !== null && (
        <li>
          Reading plan:{" "}
          {plan.available ? (
            <Link href={`/account/plans/${plan.slug}`} className="underline">
              {plan.title}
              {plan.day !== null && `, day ${plan.day}`}
            </Link>
          ) : (
            <span className="text-muted-foreground">no longer available</span>
          )}
        </li>
      )}
    </ul>
  );
}
