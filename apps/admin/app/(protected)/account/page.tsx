import { auth } from "@clerk/nextjs/server";
import type { MeResponse, OwnProfileResponse } from "@repo/types";
import { AccountView } from "@/components/account-view";
import { Page, Unavailable } from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";

export const metadata = { title: "Your account" };

export default async function AccountPage() {
  await auth.protect();
  const [me, own] = await Promise.all([
    loadAdmin<MeResponse>("/v1/admin/me"),
    loadAdmin<OwnProfileResponse>("/v1/admin/me/profile"),
  ]);
  if (!me.ok) {
    return (
      <Page title="Your account">
        <Unavailable status={me.status} code={me.code} />
      </Page>
    );
  }
  return <AccountView me={me.data} own={own.ok ? own.data : null} />;
}
