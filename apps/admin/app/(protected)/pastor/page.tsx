import { auth } from "@clerk/nextjs/server";
import type {
  PastorOverviewResponse,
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
  appointPastorAction,
  endPastorAction,
  invitePastorAction,
  revokeInvitationAction,
  setPastorPermissionsAction,
} from "../actions";

const date = (iso: string | null) =>
  iso === null ? "—" : new Date(iso).toLocaleDateString();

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
  const { active, pendingInvitation, history, candidates } = overview.data;

  return (
    <Page
      title="Pastor"
      intro="One active Pastor at a time. Every change here is checked by the API (pastor.appoint)."
    >
      <Feedback searchParams={params} />

      <Card title="Current Pastor">
        {active === null ? (
          <p className="text-sm text-muted-foreground">No active Pastor.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              <span className="font-medium">
                {active.user?.name ?? "(no name)"}
              </span>{" "}
              <span className="text-muted-foreground">
                {active.user?.email}
              </span>{" "}
              · since {date(active.activatedAt)}
            </p>
            <PermissionList permissions={active.permissions} />
            <form action={endPastorAction} className="flex items-center gap-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="confirm" required /> I want to end
                this appointment
              </label>
              <button type="submit" className={secondaryButtonClass}>
                End appointment
              </button>
            </form>
          </div>
        )}
      </Card>

      {active !== null && catalogue.ok && (
        <Card title="Pastor's permissions">
          <form action={setPastorPermissionsAction} className="space-y-4">
            <PermissionChecklist
              catalogue={catalogue.data.permissions}
              pools={["PASTOR", "CONTRIBUTOR"]}
              assigned={active.permissions}
            />
            <button type="submit" className={buttonClass}>
              Save permissions
            </button>
          </form>
        </Card>
      )}

      <Card title="Pending Pastor invitation">
        {pendingInvitation === null ? (
          <p className="text-sm text-muted-foreground">
            None. A pending invitation is not a Pastor until accepted.
          </p>
        ) : (
          <div className="flex items-center justify-between gap-4 text-sm">
            <span>
              {pendingInvitation.email}{" "}
              <Badge>{pendingInvitation.status}</Badge>{" "}
              <span className="text-muted-foreground">
                expires {date(pendingInvitation.expiresAt)}
              </span>
            </span>
            <form action={revokeInvitationAction}>
              <input
                type="hidden"
                name="invitationId"
                value={pendingInvitation.id}
              />
              <input type="hidden" name="section" value="/pastor" />
              <button type="submit" className={secondaryButtonClass}>
                Revoke
              </button>
            </form>
          </div>
        )}
      </Card>

      <Card title="Invite a Pastor">
        <form action={invitePastorAction} className="space-y-3 text-sm">
          <input
            type="email"
            name="email"
            required
            placeholder="pastor@example.org"
            className={`${inputClass} w-full`}
          />
          {active !== null && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="replaceActive" /> Replace the current
              Pastor when this invitation is accepted
            </label>
          )}
          <button type="submit" className={buttonClass}>
            Send invitation
          </button>
        </form>
      </Card>

      <Card title="Appoint an existing account">
        {candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No other active privileged accounts.
          </p>
        ) : (
          <form action={appointPastorAction} className="space-y-3 text-sm">
            <select name="userId" required className={`${inputClass} w-full`}>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name ?? "(no name)"} — {c.email ?? "no email"}
                </option>
              ))}
            </select>
            {active !== null && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="replaceActive" /> Replace the
                current Pastor now
              </label>
            )}
            <button type="submit" className={buttonClass}>
              Appoint
            </button>
          </form>
        )}
      </Card>

      <Card title="History">
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No earlier appointments.
          </p>
        ) : (
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                {h.user?.name ?? "(invitation not accepted)"} ·{" "}
                <Badge>{h.status}</Badge>{" "}
                <span className="text-muted-foreground">
                  {date(h.activatedAt)} – {date(h.endedAt)} {h.endReason ?? ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
