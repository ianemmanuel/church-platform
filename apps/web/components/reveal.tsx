"use client";

import { useEffect, useRef, type ComponentProps } from "react";

/**
 * Fades a section up the first time it is scrolled to. The markup is visible
 * by default: only this effect, once running, hides what is still below the
 * fold. No JavaScript, no observer or reduced motion means no hiding.
 */
export function Reveal(props: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (
      element === null ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      element.getBoundingClientRect().top < window.innerHeight
    ) {
      return;
    }
    element.dataset["reveal"] = "wait";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting !== true) return;
        element.dataset["reveal"] = "";
        observer.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      element.dataset["reveal"] = "";
    };
  }, []);
  return <div ref={ref} data-reveal="" {...props} />;
}
