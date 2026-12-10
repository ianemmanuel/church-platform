import { ShieldCheck } from "lucide-react";

export default function AdminHomePage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section className="w-full max-w-md space-y-4 rounded-xl border bg-card p-8 shadow-sm">
        <ShieldCheck aria-hidden className="size-8 text-muted-foreground" />
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Administration
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Privileged workspace for the platform owner and pastor. Secure
            sign-in and the dashboard arrive in upcoming phases.
          </p>
        </div>
      </section>
    </main>
  );
}
