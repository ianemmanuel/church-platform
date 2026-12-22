import { auth } from "@clerk/nextjs/server";
import type { MeResponse } from "@repo/types";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-shell";
import { loadAdmin } from "@/lib/admin-data";
import { loadAttention } from "@/lib/attention";
import { ROLE_NAMES } from "@/lib/format";
import { visibleSections } from "@/lib/navigation";

/**
 * Everything in this route group requires a signed-in PRIVILEGED Clerk
 * session. Each page also calls auth.protect() itself, because layouts are
 * not re-run on every navigation.
 *
 * Signing in is authentication only. The navigation reflects the
 * permissions the API reports; the API authorizes every page and action
 * again, so hiding a link is never the protection.
 */
export default async function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await auth.protect();
  const me = await loadAdmin<MeResponse>("/v1/admin/me");
  const sections = visibleSections(me.ok ? me.data.permissions : []);

  const attention = me.ok ? await loadAttention(me.data) : [];
  const role = me.ok ? me.data.roles[0] : undefined;

  return (
    <AdminShell
      sections={sections}
      attention={attention}
      person={{
        name: me.ok ? me.data.name : null,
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
