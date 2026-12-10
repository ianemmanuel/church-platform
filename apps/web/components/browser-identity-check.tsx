"use client";

import { useAuth } from "@clerk/nextjs";
import type { IdentityResponse } from "@repo/types";
import { useState } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";

/**
 * Calls the API directly from the browser with this app's Clerk session
 * token (Authorization: Bearer). This is the cross-origin path that CORS
 * governs; server components call the API server-to-server instead.
 */
export function BrowserIdentityCheck() {
  const { getToken } = useAuth();
  const [result, setResult] = useState<string>("Not checked yet.");

  async function check() {
    setResult("Checking…");
    try {
      const identity = await apiGet<IdentityResponse>(
        "/v1/public/identity",
        await getToken(),
      );
      setResult(
        `Verified by the API: ${identity.domain} identity ${identity.subject}`,
      );
    } catch (error) {
      setResult(
        error instanceof ApiRequestError
          ? `Rejected (${error.status} ${error.code})`
          : "Unexpected error",
      );
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void check()}
        className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
      >
        Verify from the browser
      </button>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {result}
      </p>
    </div>
  );
}
