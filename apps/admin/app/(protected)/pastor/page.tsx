import { auth } from "@clerk/nextjs/server";
import type {
  PastorOverviewResponse,
  PermissionCatalogueResponse,
} from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import { Checkbox } from "@repo/ui/components/checkbox";
import { Input } from "@repo/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@repo/ui/components/native-select";
import { EmptyState } from "@repo/ui/components/empty-state";
import { MailIcon, UserRoundIcon } from "lucide-react";
import {
  Card,
  Feedback,
  Notice,
  Page,
  PermissionChecklist,
  Unavailable,
} from "@/components/admin-ui";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import {
  InvitedPerson,
  NameFields,
  OfficialNameForm,
  PersonHeading,
  ProfileFacts,
} from "@/components/staff-profile";
import { loadAdmin } from "@/lib/admin-data";
import { formatDay, INVITATION_STATUS } from "@/lib/format";
import {
  appointPastorAction,
  endPastorAction,
  invitePastorAction,
  revokeInvitationAction,
  setPastorPermissionsAction,
} from "../actions";

const date = (iso: string | null) => (iso === null ? "today" : formatDay(iso));

export default async function PastorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const [overview, catalogue] = await Promise.all([
    loadAdmin<PastorOverviewResponse>("/v1/admin/pastor"),
    loadAdmin<PermissionCatalogueResponse>("/v1/admin/permissions"),
  ]);
  const params = await searchParams;
  if (!overview.ok) {
    return (
      <Page title="Pastor">
        <Unavailable status={overview.status} code={overview.code} />
      </Page>
    );
  }
  const { active, activeProfile, pendingInvitation, history, candidates } =
    overview.data;
  const managesContributors =
    active === null ||
    (
      [
        "contributors.view",
        "contributors.invite",
        "contributors.manage",
      ] as const
    ).every((key) => active.permissions.includes(key));

  return (
    <Page
      title="Pastor"
      intro="The church has one active Pastor at a time. An invited Pastor takes office only on accepting."
    >
      <Feedback searchParams={params} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Current Pastor">
          {active === null ? (
            <EmptyState icon={<UserRoundIcon />} title="No active Pastor">
              Invite someone, or appoint an existing account.
            </EmptyState>
          ) : (
            <>
              <PersonHeading name={active.user?.name ?? null} />
              {activeProfile !== null && (
                <ProfileFacts
                  profile={activeProfile}
                  dates={[["Pastor since", active.activatedAt]]}
                />
              )}
              <div className="border-t pt-4">
                <ConfirmAction
                  action={endPastorAction}
                  fields={{ confirm: "on" }}
                  trigger="End appointment"
                  title="End this appointment?"
                  description={`${active.user?.name ?? "The Pastor"} loses every permission of the office immediately. Sermons they wrote or approved stay.`}
                  confirm="End appointment"
                />
              </div>
            </>
          )}
        </Card>

        <Card title="Pending invitation">
          {pendingInvitation === null ? (
            <EmptyState icon={<MailIcon />} title="No invitation is pending" />
          ) : (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <InvitedPerson invitation={pendingInvitation} />
                <Badge variant="muted">
                  {INVITATION_STATUS[pendingInvitation.status]}
                </Badge>
              </div>
              {pendingInvitation.expiresAt !== null && (
                <p className="text-muted-foreground">
                  Expires {date(pendingInvitation.expiresAt)}
                </p>
              )}
              <ConfirmAction
                action={revokeInvitationAction}
                fields={{
                  invitationId: pendingInvitation.id,
                  section: "/pastor",
                }}
                trigger="Withdraw"
                title="Withdraw this invitation?"
                description={`The link sent to ${pendingInvitation.email} stops working.`}
                confirm="Withdraw invitation"
              />
            </div>
          )}
        </Card>
      </div>

      {activeProfile?.canEditName === true && (
        <Card title="Official name">
          <OfficialNameForm profile={activeProfile} />
        </Card>
      )}

      {!managesContributors && (
        <Notice tone="warning">
          This Pastor cannot fully manage Contributors yet. Turn on “See
          Contributors”, “Invite Contributors” and “Manage Contributors” below.
          The Pastor can only give Contributors writing permissions that they
          hold themselves.
        </Notice>
      )}

      {active !== null && catalogue.ok && (
        <Card title="What the Pastor can do">
          <form action={setPastorPermissionsAction} className="space-y-5">
            <PermissionChecklist
              catalogue={catalogue.data.permissions}
              pools={["PASTOR", "CONTRIBUTOR"]}
              assigned={active.permissions}
            />
            <SubmitButton>Save permissions</SubmitButton>
          </form>
        </Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Invite a Pastor">
          <form action={invitePastorAction} className="space-y-4">
            <NameFields />
            <label className="flex flex-col gap-2 text-sm font-medium">
              Email address
              <Input
                type="email"
                name="email"
                required
                autoComplete="off"
                spellCheck={false}
                placeholder="pastor@example.org"
              />
            </label>
            {active !== null && (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <Checkbox name="replaceActive" />
                Replace the current Pastor when this invitation is accepted
              </label>
            )}
            <SubmitButton>
              <MailIcon aria-hidden />
              Send invitation
            </SubmitButton>
          </form>
        </Card>

        <Card title="Appoint an existing account">
          {candidates.length === 0 ? (
            <EmptyState
              icon={<UserRoundIcon />}
              title="No other active accounts"
            />
          ) : (
            <form action={appointPastorAction} className="space-y-4">
              <label className="flex flex-col gap-2 text-sm font-medium">
                Account
                <NativeSelect name="userId" required>
                  {candidates.map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name ?? "(no name)"} ({c.email ?? "no email"})
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {active !== null && (
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <Checkbox name="replaceActive" />
                  Replace the current Pastor now
                </label>
              )}
              <SubmitButton>Appoint</SubmitButton>
            </form>
          )}
        </Card>
      </div>

      <Card title="History">
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            There are no earlier appointments.
          </p>
        ) : (
          <ul className="-my-2 divide-y text-sm">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3"
              >
                <span className="flex-1 font-medium">
                  {h.user?.name ?? "(invitation not accepted)"}
                </span>
                <span className="text-muted-foreground">
                  {h.activatedAt === null
                    ? "Never took office"
                    : `${date(h.activatedAt)} to ${date(h.endedAt)}`}
                </span>
                <Badge variant="muted">
                  {h.status.charAt(0) + h.status.slice(1).toLowerCase()}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
