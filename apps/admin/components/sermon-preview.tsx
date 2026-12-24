import { MessageBody } from "@repo/ui/components/message-body";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import {
  referenceFromRow,
  scriptureRowsError,
} from "@repo/ui/lib/scripture-rows";
import Image from "next/image";
import type { FormState } from "@/lib/message-form";

/** The sermon laid out as on the public site, from what is in the editor. */
export function SermonPreview({
  form,
  coverUrl,
  author,
}: {
  form: FormState;
  coverUrl: string | null;
  author: string | null;
}) {
  // A half-typed reference has no label yet.
  const scripture =
    scriptureRowsError(form.scripture) === null
      ? form.scripture.map((row) => scriptureLabel(referenceFromRow(row)))
      : [];
  return (
    <article className="rounded-lg border bg-background px-5 py-8 sm:px-10 sm:py-12">
      <header className="mx-auto max-w-2xl text-center">
        {scripture.length > 0 && (
          <p className="font-medium text-gold-strong">{scripture.join(", ")}</p>
        )}
        <p className="mt-3 font-serif text-3xl leading-[1.1] font-medium tracking-tight text-balance break-words sm:text-display-sm">
          {form.title.trim() === "" ? "Untitled sermon" : form.title}
        </p>
        {form.excerpt.trim() !== "" && (
          <p className="mt-4 font-serif text-lg leading-relaxed text-pretty text-muted-foreground italic">
            {form.excerpt}
          </p>
        )}
        {author !== null && (
          <p className="mt-4 text-sm font-medium">{author}</p>
        )}
      </header>
      {coverUrl !== null && (
        <div className="relative mx-auto mt-8 aspect-video max-w-3xl overflow-hidden rounded-xl bg-muted shadow-raised">
          <Image
            src={coverUrl}
            alt={form.coverAlt}
            fill
            unoptimized
            className="object-cover"
          />
        </div>
      )}
      <div className="mx-auto mt-9 max-w-[39rem]">
        {form.body.trim() === "" ? (
          <p className="text-center text-muted-foreground">
            The sermon text appears here.
          </p>
        ) : (
          <MessageBody body={form.body} />
        )}
      </div>
      {form.topics.length > 0 && (
        <p className="mx-auto mt-9 max-w-[39rem] border-t pt-5 text-sm text-muted-foreground">
          Topics: {form.topics.join(", ")}
        </p>
      )}
    </article>
  );
}
