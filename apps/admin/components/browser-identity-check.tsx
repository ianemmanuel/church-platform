"use client";

import { useAuth } from "@clerk/nextjs";
import type { IdentityResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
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
        "/v1/admin/identity",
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
    <div className="flex flex-wrap items-center gap-3 border-t pt-4">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void check()}
      >
        Check my session
      </Button>
      <p
        className="min-w-0 text-sm break-words text-muted-foreground"
        aria-live="polite"
      >
        {result}
      </p>
    </div>
  );
}
