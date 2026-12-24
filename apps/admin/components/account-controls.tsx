"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import type { IdentityResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { UserRoundCogIcon } from "lucide-react";
import { useState } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";

/** Opens Clerk's own profile window: names, email, password, devices. */
export function ManageSignIn() {
  const clerk = useClerk();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => clerk.openUserProfile()}
    >
      <UserRoundCogIcon aria-hidden />
      Manage sign-in details
    </Button>
  );
}

const FAILURES: Record<number, string> = {
  401: "The server did not accept your sign-in. Sign out, then sign in again.",
  429: "Too many requests in a short time. Wait a minute, then try again.",
};

/**
 * Calls the API directly from the browser with this app's Clerk session
 * token (Authorization: Bearer). This is the cross-origin path that CORS
 * governs; server components call the API server-to-server instead.
 */
export function SessionCheck() {
  const { getToken } = useAuth();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ text: string; reference: string }>();

  async function check() {
    setChecking(true);
    try {
      const identity = await apiGet<IdentityResponse>(
        "/v1/admin/identity",
        await getToken(),
      );
      setResult({
        text: "Your sign-in is working. The server recognizes your account.",
        reference: identity.subject,
      });
    } catch (error) {
      setResult(
        error instanceof ApiRequestError
          ? {
              text:
                FAILURES[error.status] ??
                "The server could not confirm your sign-in. Try again in a moment.",
              reference: `${error.status} ${error.code}`,
            }
          : {
              text: "The server could not be reached. Check your connection, then try again.",
              reference: "no response",
            },
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-4">
      <Button
        type="button"
        variant="outline"
        disabled={checking}
        onClick={() => void check()}
      >
        {checking ? "Checking…" : "Check my sign-in"}
      </Button>
      <div aria-live="polite" className="text-sm">
        {result !== undefined && (
          <>
            <p className="font-medium">{result.text}</p>
            <p className="mt-1 break-all text-muted-foreground">
              Reference for support: {result.reference}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
