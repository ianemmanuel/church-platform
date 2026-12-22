import { LockIcon } from "lucide-react";

export function NotePrivacy() {
  return (
    <p className="flex gap-3 text-sm leading-relaxed text-muted-foreground">
      <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-gold" />
      <span>
        Notes are private to your account. They are not end-to-end encrypted:
        the people who operate the database could technically read what is
        stored.
      </span>
    </p>
  );
}
