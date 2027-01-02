import { auth } from "@clerk/nextjs/server";
import type { ContributorsResponse, MeResponse } from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { EmptyState } from "@repo/ui/components/empty-state";
import { FeatherIcon, MailIcon } from "lucide-react";
import Link from "next/link";
import { Card, Feedback, Page, Unavailable } from "@/components/admin-ui";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import {
  ContributorBadges,
  InvitedPerson,
  NameFields,
} from "@/components/staff-profile";
import { loadAdmin } from "@/lib/admin-data";
import { INVITATION_STATUS, initials } from "@/lib/format";
import { inviteContributorAction, revokeInvitationAction } from "../actions";

export default async function ContributorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const [list, me] = await Promise.all([
    loadAdmin<ContributorsResponse>("/v1/admin/contributors"),
    loadAdmin<MeResponse>("/v1/admin/me"),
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
              <NameFields />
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
                  <InvitedPerson invitation={i} />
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

      <Card title="Contributors">
        {list.data.contributors.length === 0 ? (
          <EmptyState icon={<FeatherIcon />} title="No Contributors yet">
            Invite someone who will write sermons for review.
          </EmptyState>
        ) : (
          <ul className="-my-2 divide-y text-sm">
            {list.data.contributors.map((c) => (
              <li
                key={c.membershipId}
                className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4"
              >
                <Avatar aria-hidden className="size-10">
                  <AvatarFallback className="bg-muted font-semibold">
                    {initials(c.user.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium break-words">
                    {c.user.name ?? "(no name)"}
                  </p>
                  <p className="truncate text-muted-foreground">
                    {c.user.email ?? "no email"}
                  </p>
                </div>
                {!c.officialNameSet && (
                  <Badge variant="muted">Official name not set</Badge>
                )}
                <ContributorBadges
                  status={c.status}
                  accountStatus={c.accountStatus}
                />
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/contributors/${c.membershipId}`}
                    prefetch={false}
                  >
                    {canManage ? "View and manage" : "View details"}
                    <span className="sr-only">
                      : {c.user.name ?? c.user.email}
                    </span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
