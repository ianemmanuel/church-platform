"use client";

import { useEffect } from "react";
import { toast } from "@repo/ui/components/sonner";

/**
 * Announces a Server Action's result, then drops the code from the address
 * so that a reload or a shared link does not repeat it.
 */
export function ResultToast({ text }: { text: string }) {
  useEffect(() => {
    toast.success(text, { id: text });
    const url = new URL(window.location.href);
    url.searchParams.delete("notice");
    window.history.replaceState(null, "", url);
  }, [text]);
  return null;
}
