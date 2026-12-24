import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** Teaches the merge about the design tokens declared in globals.css. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["2xs", "reading", "title", "display-sm", "display"],
      shadow: ["resting", "raised", "overlay"],
      ease: ["calm"],
      animate: ["rise", "slow-zoom", "settle"],
    },
  },
});

/** Merges conditional class names and resolves Tailwind utility conflicts. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
