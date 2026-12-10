import { auth } from "@clerk/nextjs/server";
import type { MeResponse, PermissionCatalogueResponse } from "@repo/types";
import { BrowserIdentityCheck } from "@/components/browser-identity-check";
import { Badge, Card, Page, Unavailable } from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";

const ROLE_TEXT = {
  SUPER_ADMIN:
    "Platform administrator: every permission. Granted only from the server terminal.",
  PASTOR:
    "Pastor: the permissions the platform administrator assigned to the current appointment.",
  CONTRIBUTOR:
    "Contributor: the permissions the Pastor assigned to you, from the Contributor pool.",
} as const;

export default async function OverviewPage() {
  await auth.protect();
  const [me, catalogue] = await Promise.all([
    loadAdmin<MeResponse>("/v1/admin/me"),
    loadAdmin<PermissionCatalogueResponse>("/v1/admin/permissions"),
  ]);
  if (!me.ok) {
    return (
      <Page title="Overview">
        <Unavailable status={me.status} code={me.code} />
      </Page>
    );
  }
  const describe = new Map(
    catalogue.ok
      ? catalogue.data.permissions.map((p) => [p.key, p.description])
      : [],
  );
  const { accountStatus, roles, permissions, contributorStatus } = me.data;

  return (
    <Page
      title={`Welcome${me.data.name === null ? "" : `, ${me.data.name}`}`}
      intro="Your access, as computed by the API for this request."
    >
      <Card title="Account">
        <p className="flex items-center gap-2 text-sm">
          Status:{" "}
          <Badge tone={accountStatus === "ACTIVE" ? "default" : "warning"}>
            {accountStatus}
          </Badge>
        </p>
        {accountStatus === "NOT_SYNCED" && (
          <p className="text-sm text-muted-foreground">
            Your account has not reached the platform yet (it arrives by webhook
            shortly after sign-up).
          </p>
        )}
        {accountStatus !== "ACTIVE" && accountStatus !== "NOT_SYNCED" && (
          <p className="text-sm text-muted-foreground">
            While your account is not active you have no permissions.
          </p>
        )}
        {contributorStatus === "SUSPENDED" && (
          <p className="text-sm text-muted-foreground">
            Your Contributor access is suspended by the Pastor.
          </p>
        )}
      </Card>

      <Card title="Roles">
        {roles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No role yet. Roles come from the platform administrator (Pastor
            appointment) or an accepted invitation.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {roles.map((r) => (
              <li key={r}>
                <Badge>{r}</Badge>{" "}
                <span className="text-muted-foreground">{ROLE_TEXT[r]}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Effective permissions">
        {permissions.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {permissions.map((p) => (
              <li key={p}>
                <code className="font-medium">{p}</code>
                <span className="text-muted-foreground">
                  {" "}
                  — {describe.get(p) ?? ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {roles.includes("CONTRIBUTOR") && (
        <Card title="Content">
          <p className="text-sm text-muted-foreground">
            Drafting and submitting sermons arrives with the content module.
            Your permissions above already define what you will be able to do
            there.
          </p>
        </Card>
      )}

      <Card title="Session check (browser → API)">
        <BrowserIdentityCheck />
      </Card>
    </Page>
  );
}
