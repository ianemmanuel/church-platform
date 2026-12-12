import { BookOpen } from "lucide-react";
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <BookOpen aria-hidden className="size-10 text-muted-foreground" />
      <div className="space-y-3">
        <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
          Public application
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Church Platform
        </h1>
        <p className="text-lg leading-relaxed text-muted-foreground">
          Sermons, announcements and Bible reading plans for visitors and
          members will live here.
        </p>
        <p>
          <Link
            href="/sermons"
            className="font-medium underline underline-offset-4"
          >
            Read the sermons →
          </Link>
        </p>
      </div>
    </main>
  );
}
