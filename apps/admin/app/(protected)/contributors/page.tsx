import { auth } from "@clerk/nextjs/server";
import type {
  ContributorsResponse,
  MeResponse,
  PermissionCatalogueResponse,
} from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import { Input } from "@repo/ui/components/input";
import { EmptyState } from "@repo/ui/components/empty-state";
import { BanIcon, CircleCheckIcon, FeatherIcon, MailIcon } from "lucide-react";
import {
  Card,
  Feedback,
  Page,
  PermissionChecklist,
  PermissionList,
  Unavailable,
} from "@/components/admin-ui";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import { loadAdmin } from "@/lib/admin-data";
import { ACCOUNT_STATUS, INVITATION_STATUS } from "@/lib/format";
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
      intro="People who write sermons for review. They can only receive writing permissions."
    >
      <Feedback searchParams={params} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {canInvite && (
          <Card title="Invite a Contributor">
            <form action={inviteContributorAction} className="space-y-4">
              <label className="flex flex-col gap-2 text-sm font-medium">
                Email address
                <Input
                  type="email"
                  name="email"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="writer@example.org"
                />
              </label>
              <SubmitButton>
                <MailIcon aria-hidden />
                Send invitation
              </SubmitButton>
            </form>
          </Card>
        )}
        <Card title="Pending invitations">
          {list.data.pendingInvitations.length === 0 ? (
            <EmptyState
              icon={<MailIcon />}
              title="No invitations are pending"
            />
          ) : (
            <ul className="-my-2 divide-y text-sm">
              {list.data.pendingInvitations.map((i) => (
                <li
                  key={i.id}
                  className="flex flex-wrap items-center gap-3 py-3"
                >
                  <span className="min-w-0 flex-1 font-medium break-all">
                    {i.email}
                  </span>
                  <Badge variant="muted">{INVITATION_STATUS[i.status]}</Badge>
                  {canInvite && (
                    <ConfirmAction
                      action={revokeInvitationAction}
                      fields={{ invitationId: i.id, section: "/contributors" }}
                      size="sm"
                      trigger="Withdraw"
                      title="Withdraw this invitation?"
                      description={`The link sent to ${i.email} stops working.`}
                      confirm="Withdraw invitation"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {list.data.contributors.length === 0 ? (
        <Card title="Contributors">
          <EmptyState icon={<FeatherIcon />} title="No Contributors yet">
            Invite someone who will write sermons for review.
          </EmptyState>
        </Card>
      ) : (
        list.data.contributors.map((c) => {
          const name = c.user.name ?? c.user.email ?? "Contributor";
          const fields = (status: string) => ({
            membershipId: c.membershipId,
            status,
          });
          return (
            <Card
              key={c.membershipId}
              title={name}
              action={
                <span className="flex flex-wrap gap-1.5">
                  <Badge
                    variant={c.status === "ACTIVE" ? "success" : "warning"}
                  >
                    {c.status === "ACTIVE" ? (
                      <CircleCheckIcon aria-hidden />
                    ) : (
                      <BanIcon aria-hidden />
                    )}
                    {c.status === "ACTIVE"
                      ? "Active"
                      : c.status === "SUSPENDED"
                        ? "Suspended"
                        : "Removed"}
                  </Badge>
                  {c.accountStatus !== "ACTIVE" && (
                    <Badge variant="warning">
                      <BanIcon aria-hidden />
                      Account: {ACCOUNT_STATUS[c.accountStatus].toLowerCase()}
                    </Badge>
                  )}
                </span>
              }
            >
              <p className="-mt-3 text-sm text-muted-foreground">
                {c.user.email}
              </p>
              {canManage && catalogue.ok ? (
                <>
                  <form
                    action={setContributorPermissionsAction}
                    className="space-y-4"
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
                    <SubmitButton>Save permissions</SubmitButton>
                  </form>
                  {c.status !== "REMOVED" && (
                    <div className="flex flex-wrap gap-2 border-t pt-4">
                      {c.status === "ACTIVE" ? (
                        <ConfirmAction
                          action={setContributorStatusAction}
                          fields={fields("SUSPENDED")}
                          trigger="Suspend"
                          title={`Suspend ${name} as a Contributor?`}
                          description="They cannot write or submit sermons until you make them active again. Their sermons stay."
                          confirm="Suspend"
                        />
                      ) : (
                        <form action={setContributorStatusAction}>
                          <input
                            type="hidden"
                            name="membershipId"
                            value={c.membershipId}
                          />
                          <input type="hidden" name="status" value="ACTIVE" />
                          <SubmitButton variant="outline">
                            Make active again
                          </SubmitButton>
                        </form>
                      )}
                      <ConfirmAction
                        action={setContributorStatusAction}
                        fields={fields("REMOVED")}
                        trigger="Remove"
                        title={`Remove ${name} as a Contributor?`}
                        description="This is final for this membership. Their sermons stay, and their name stays on them."
                        confirm="Remove Contributor"
                      />
                    </div>
                  )}
                </>
              ) : (
                <PermissionList permissions={c.permissions} />
              )}
            </Card>
          );
        })
      )}
    </Page>
  );
}
