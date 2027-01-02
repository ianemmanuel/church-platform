import { auth } from "@clerk/nextjs/server";
import type {
  ContributorDetailResponse,
  MeResponse,
  PermissionCatalogueResponse,
} from "@repo/types";
import { notFound } from "next/navigation";
import {
  Card,
  Feedback,
  Notice,
  Page,
  PermissionChecklist,
  PermissionList,
  Unavailable,
} from "@/components/admin-ui";
import { ConfirmAction, SubmitButton } from "@/components/confirm-action";
import {
  ContributorBadges,
  OfficialNameForm,
  PersonHeading,
  ProfileFacts,
} from "@/components/staff-profile";
import { loadAdmin } from "@/lib/admin-data";
import {
  setContributorPermissionsAction,
  setContributorStatusAction,
} from "../../actions";

const BACK = { href: "/contributors", label: "Contributors" };

export const metadata = { title: "Contributor" };

export default async function ContributorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const id = encodeURIComponent((await params).id);
  const [detail, me, catalogue] = await Promise.all([
    loadAdmin<ContributorDetailResponse>(`/v1/admin/contributors/${id}`),
    loadAdmin<MeResponse>("/v1/admin/me"),
    loadAdmin<PermissionCatalogueResponse>("/v1/admin/permissions"),
  ]);
  if (!detail.ok) {
    if (detail.status === 404) notFound();
    return (
      <Page title="Contributor" back={BACK}>
        <Unavailable status={detail.status} code={detail.code} />
      </Page>
    );
  }
  const { membershipId, profile, status, permissions, isSelf } = detail.data;
  const name = profile.name ?? profile.email ?? "Contributor";
  const removed = status === "REMOVED";
  // Presentation only: the API checks each action again.
  const canManage =
    me.ok &&
    me.data.permissions.includes("contributors.manage") &&
    !isSelf &&
    !removed;

  return (
    <Page
      title={name}
      intro="A Contributor writes sermons for review."
      back={BACK}
      badge={
        <ContributorBadges
          status={status}
          accountStatus={profile.accountStatus}
        />
      }
    >
      <Feedback searchParams={await searchParams} />
      {isSelf && (
        <Notice>
          These are your own details. Someone else has to change your name,
          status or permissions.
        </Notice>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Details">
          <PersonHeading name={profile.name} />
          <ProfileFacts
            profile={profile}
            dates={[
              ["Contributor since", detail.data.contributorSince],
              ["Removed", detail.data.removedAt],
            ]}
          />
        </Card>
        {profile.canEditName && !removed && (
          <Card title="Official name">
            <OfficialNameForm profile={profile} membershipId={membershipId} />
          </Card>
        )}
      </div>

      <Card title="What they can do">
        {canManage && catalogue.ok ? (
          <form action={setContributorPermissionsAction} className="space-y-4">
            <input type="hidden" name="membershipId" value={membershipId} />
            <PermissionChecklist
              catalogue={catalogue.data.permissions}
              pools={["CONTRIBUTOR"]}
              assigned={permissions}
            />
            <SubmitButton>Save permissions</SubmitButton>
          </form>
        ) : (
          <PermissionList permissions={removed ? [] : permissions} />
        )}
      </Card>

      {canManage && (
        <Card title="Membership">
          <div className="flex flex-wrap gap-2">
            {status === "ACTIVE" ? (
              <ConfirmAction
                action={setContributorStatusAction}
                fields={{ membershipId, status: "SUSPENDED" }}
                trigger="Suspend"
                title={`Suspend ${name} as a Contributor?`}
                description="They cannot write or submit sermons until you make them active again. Their sermons stay."
                confirm="Suspend"
              />
            ) : (
              <form action={setContributorStatusAction}>
                <input type="hidden" name="membershipId" value={membershipId} />
                <input type="hidden" name="status" value="ACTIVE" />
                <SubmitButton variant="outline">Make active again</SubmitButton>
              </form>
            )}
            <ConfirmAction
              action={setContributorStatusAction}
              fields={{ membershipId, status: "REMOVED" }}
              trigger="Remove"
              title={`Remove ${name} as a Contributor?`}
              description="This is final for this membership. Their sermons stay, and their name stays on them."
              confirm="Remove Contributor"
            />
          </div>
        </Card>
      )}
    </Page>
  );
}
