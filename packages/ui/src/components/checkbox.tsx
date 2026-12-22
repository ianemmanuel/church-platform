import { cn } from "@repo/ui/lib/utils";
import type * as React from "react";

/**
 * A native checkbox in the brand's colours. Native on purpose: the forms that
 * use it post `name`/`value` pairs from Server Components.
 */
export function Checkbox({
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        "size-4.5 shrink-0 rounded-sm accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
