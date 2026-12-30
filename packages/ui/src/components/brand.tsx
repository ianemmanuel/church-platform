import { BRAND } from "@repo/ui/lib/brand";
import { cn } from "@repo/ui/lib/utils";

/** The logo: a simple cross in a quatrefoil. Swap this SVG for the real one. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-9 shrink-0", className)}
    >
      <path d="M20 3.5c3.6 0 6 2.5 6.6 5.6 .3 1.8 2.5 4 4.3 4.3C34 14 36.5 16.4 36.5 20s-2.5 6-5.6 6.6c-1.8 .3-4 2.5-4.3 4.3C26 34 23.6 36.5 20 36.5s-6-2.5-6.6-5.6c-.3-1.8-2.5-4-4.3-4.3C6 26 3.5 23.6 3.5 20s2.5-6 5.6-6.6c1.8-.3 4-2.5 4.3-4.3C14 6 16.4 3.5 20 3.5Z" />
      <path d="M20 11.5v17M14.5 17.2h11" strokeWidth="2.2" />
    </svg>
  );
}

/**
 * Mark, initials and a second line: the church's full name, or `label` when
 * given. Colour comes from the surrounding text.
 */
export function Brand({
  label,
  compact = false,
  initialsOnPhones = false,
  className,
}: {
  label?: string;
  /** Hide the words visually (collapsed sidebar); they stay readable. */
  compact?: boolean;
  /** Show only the initials on narrow screens; the name stays readable. */
  initialsOnPhones?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <BrandMark />
      <span className={cn("grid leading-none", compact && "sr-only")}>
        <span className="text-base font-semibold tracking-tight">
          {BRAND.initials}
        </span>
        {label === undefined ? (
          <span
            className={cn(
              "mt-1 text-2xs leading-tight font-medium opacity-80",
              initialsOnPhones && "max-sm:sr-only",
            )}
          >
            {BRAND.name}
          </span>
        ) : (
          <span className="mt-1 text-2xs font-medium tracking-[0.18em] uppercase opacity-80">
            {label}
          </span>
        )}
      </span>
    </span>
  );
}
