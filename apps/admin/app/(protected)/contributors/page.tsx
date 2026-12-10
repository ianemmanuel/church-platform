import { auth } from "@clerk/nextjs/server";
import type {
  ContributorsResponse,
  MeResponse,
  PermissionCatalogueResponse,
} from "@repo/types";
import {
  Badge,
  buttonClass,
  Card,
  Feedback,
  inputClass,
  Page,
  PermissionChecklist,
  PermissionList,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";
import {
  inviteContributorAction,
  revokeInvitationAction,
  setContributorPermissionsAction,
  setContributorStatusAction,
} from "../actions";

export default async function ContributorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const [list, me, catalogue] = await Promise.all([
    loadAdmin<ContributorsResponse>("/v1/admin/contributors"),
    loadAdmin<MeResponse>("/v1/admin/me"),
    loadAdmin<PermissionCatalogueResponse>("/v1/admin/permissions"),
  ]);
  const params = await searchParams;
  if (!list.ok) {
    return (
      <Page title="Contributors">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }
  // Presentation only: the API checks each action again.
  const held = new Set(me.ok ? me.data.permissions : []);
  const canInvite = held.has("contributors.invite");
  const canManage = held.has("contributors.manage");

  return (
    <Page
      title="Contributors"
      intro="Contributors receive permissions from the Contributor pool only."
    >
      <Feedback searchParams={params} />

      {canInvite && (
        <Card title="Invite a Contributor">
          <form action={inviteContributorAction} className="flex gap-3 text-sm">
            <input
              type="email"
              name="email"
              required
              placeholder="writer@example.org"
              className={`${inputClass} flex-1`}
            />
            <button type="submit" className={buttonClass}>
              Send invitation
            </button>
          </form>
        </Card>
      )}

      <Card title="Pending invitations">
        {list.data.pendingInvitations.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {list.data.pendingInvitations.map((i) => (
              <li
                key={i.id}
                className="flex items-center justify-between gap-4"
              >
                <span>
                  {i.email} <Badge>{i.status}</Badge>
                </span>
                {canInvite && (
                  <form action={revokeInvitationAction}>
                    <input type="hidden" name="invitationId" value={i.id} />
                    <input type="hidden" name="section" value="/contributors" />
                    <button type="submit" className={secondaryButtonClass}>
                      Revoke
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {list.data.contributors.length === 0 ? (
        <Card title="Contributors">
          <p className="text-sm text-muted-foreground">No Contributors yet.</p>
        </Card>
      ) : (
        list.data.contributors.map((c) => (
          <Card
            key={c.membershipId}
            title={c.user.name ?? c.user.email ?? "Contributor"}
          >
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{c.user.email}</span>
              <Badge tone={c.status === "ACTIVE" ? "default" : "warning"}>
                {c.status}
              </Badge>
              {c.accountStatus !== "ACTIVE" && (
                <Badge tone="warning">account {c.accountStatus}</Badge>
              )}
            </p>
            {canManage && catalogue.ok ? (
              <>
                <form
                  action={setContributorPermissionsAction}
                  className="space-y-3"
                >
                  <input
                    type="hidden"
                    name="membershipId"
                    value={c.membershipId}
                  />
                  <PermissionChecklist
                    catalogue={catalogue.data.permissions}
                    pools={["CONTRIBUTOR"]}
                    assigned={c.permissions}
                  />
                  <button type="submit" className={buttonClass}>
                    Save permissions
                  </button>
                </form>
                <form
                  action={setContributorStatusAction}
                  className="flex items-center gap-3 text-sm"
                >
                  <input
                    type="hidden"
                    name="membershipId"
                    value={c.membershipId}
                  />
                  <select
                    name="status"
                    defaultValue={c.status}
                    className={inputClass}
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="SUSPENDED">Suspended</option>
                    <option value="REMOVED">Removed (final)</option>
                  </select>
                  <button type="submit" className={secondaryButtonClass}>
                    Update status
                  </button>
                </form>
              </>
            ) : (
              <PermissionList permissions={c.permissions} />
            )}
          </Card>
        ))
      )}
    </Page>
  );
}
