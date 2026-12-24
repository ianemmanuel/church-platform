import { auth } from "@clerk/nextjs/server";
import type { MeResponse } from "@repo/types";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import { gateFor } from "@/lib/access";
import { loadAdmin } from "@/lib/admin-data";
import { loadAttention } from "@/lib/attention";
import { ROLE_NAMES } from "@/lib/format";
import { visibleSections } from "@/lib/navigation";

/**
 * Everything in this route group requires a signed-in PRIVILEGED Clerk
 * session. Each page also calls auth.protect() itself, because layouts are
 * not re-run on every navigation.
 *
 * Signing in is authentication only. An account the platform never
 * provisioned is sent to /no-access. The navigation reflects the permissions
 * the API reports; the API authorizes every page and action again, so
 * neither the redirect nor a hidden link is the protection.
 */
export default async function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await auth.protect();
  const me = await loadAdmin<MeResponse>("/v1/admin/me");
  if (!me.ok || gateFor(me) !== "open") redirect("/no-access");

  const sections = visibleSections(me.data.permissions);
  const attention = await loadAttention(me.data);
  const role = me.data.roles[0];

  return (
    <AdminShell
      sections={sections}
      attention={attention}
      person={{
        name: me.data.name,
        role: role === undefined ? "No role yet" : ROLE_NAMES[role],
      }}
      initiallyCollapsed={
        (await cookies()).get("admin-sidebar")?.value === "collapsed"
      }
    >
      {children}
    </AdminShell>
  );
}
