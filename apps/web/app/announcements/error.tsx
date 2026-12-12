"use client";

export default function AnnouncementsError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold">Announcements are unavailable</h1>
      <p className="text-muted-foreground">
        We could not load the announcements just now. Please try again in a
        moment.
      </p>
      <button
        type="button"
        onClick={reset}
        className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        Try again
      </button>
    </main>
  );
}
