import type { PlanDayDto } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { linkClass } from "@repo/ui/components/links";
import Link from "next/link";

/** What to read on one day. No Bible text: readers use their own Bible. */
export function PlanDayBody({ day }: { day: PlanDayDto }) {
  return (
    <div className="space-y-2">
      <ul className="font-serif text-xl leading-snug font-medium text-gold-strong">
        {day.references.map((reference, i) => (
          <li key={i}>{scriptureLabel(reference)}</li>
        ))}
      </ul>
      {day.reflection !== null && (
        <p className="leading-relaxed whitespace-pre-line text-muted-foreground">
          {day.reflection}
        </p>
      )}
      {day.sermon !== null && (
        <p className="text-sm">
          Related sermon:{" "}
          <Link href={`/sermons/${day.sermon.slug}`} className={linkClass}>
            {day.sermon.title}
          </Link>
        </p>
      )}
    </div>
  );
}

export const dayHeading = (day: PlanDayDto): string =>
  day.title === null ? `Day ${day.number}` : `Day ${day.number}: ${day.title}`;
