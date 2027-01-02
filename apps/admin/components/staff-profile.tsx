import { OFFICIAL_NAME_MAX } from "@repo/content";
import type {
  ContributorStatus,
  InvitationSummary,
  StaffName,
  StaffProfile,
} from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Badge } from "@repo/ui/components/badge";
import { Input } from "@repo/ui/components/input";
import { BanIcon, CircleCheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { setOfficialNameAction } from "@/app/(protected)/actions";
import { SubmitButton } from "@/components/confirm-action";
import { ACCOUNT_STATUS, formatDay, initials } from "@/lib/format";

/** First and last name inputs, for invitations and for editing. */
export function NameFields({ value }: { value?: StaffName | null }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="flex flex-col gap-2 text-sm font-medium">
        First name
        <Input
          name="firstName"
          required
          maxLength={OFFICIAL_NAME_MAX}
          autoComplete="off"
          defaultValue={value?.firstName}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Last name
        <Input
          name="lastName"
          required
          maxLength={OFFICIAL_NAME_MAX}
          autoComplete="off"
          defaultValue={value?.lastName}
        />
      </label>
    </div>
  );
}

/** The API refuses anyone who may not do this; `canEditName` only hides it. */
export function OfficialNameForm({
  profile,
  membershipId,
}: {
  profile: StaffProfile;
  /** Set for a Contributor; absent for the Pastor. */
  membershipId?: string;
}) {
  return (
    <form
      // A saved name must replace what the inputs hold.
      key={`${profile.officialName?.firstName} ${profile.officialName?.lastName}`}
      action={setOfficialNameAction}
      className="space-y-4"
    >
      <input type="hidden" name="userId" value={profile.id} />
      {membershipId !== undefined && (
        <input type="hidden" name="membershipId" value={membershipId} />
      )}
      <NameFields value={profile.officialName} />
      <p className="text-sm leading-relaxed text-muted-foreground">
        {profile.officialName === null &&
          "No official name is set, so the name from their sign-in account is used. "}
        This is the name shown across the administration and on sermons they
        write. A sermon that is already published keeps its author name until it
        is published again.
      </p>
      <SubmitButton>Save name</SubmitButton>
    </form>
  );
}

export function PersonHeading({
  name,
  children,
}: {
  name: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4">
      <Avatar aria-hidden className="size-14">
        <AvatarFallback className="bg-primary text-lg font-semibold text-primary-foreground">
          {initials(name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 space-y-1.5">
        <p className="text-lg leading-tight font-semibold break-words">
          {name ?? "(no name)"}
        </p>
        {children}
      </div>
    </div>
  );
}

/** Email, names, dates and sermons of one person. */
export function ProfileFacts({
  profile,
  dates,
}: {
  profile: StaffProfile;
  /** When their roles began or ended; unknown dates are left out. */
  dates: readonly (readonly [label: string, iso: string | null])[];
}) {
  const facts: [string, string][] = [
    ["Email address", profile.email ?? "None"],
    ...(profile.signInName !== null && profile.signInName !== profile.name
      ? [["Name on sign-in account", profile.signInName] as [string, string]]
      : []),
    ...dates.flatMap(([label, iso]): [string, string][] =>
      iso === null ? [] : [[label, formatDay(iso)]],
    ),
    ["Account created", formatDay(profile.accountSince)],
    ["Sermons on the public site", String(profile.publishedSermons)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-4 border-t pt-4 text-sm sm:grid-cols-2">
      {facts.map(([label, value]) => (
        // The first fact is the email address: long, so it gets a whole row.
        <div key={label} className="min-w-0 first:col-span-full">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function InvitedPerson({
  invitation: { name, email },
}: {
  invitation: InvitationSummary;
}) {
  return (
    <span className="min-w-0 flex-1 basis-48">
      {name !== null && (
        <span className="block font-medium break-words">{name}</span>
      )}
      <span
        className={
          name === null
            ? "block font-medium break-all"
            : "block break-all text-muted-foreground"
        }
      >
        {email}
      </span>
    </span>
  );
}

const MEMBERSHIP_STATUS: Record<ContributorStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  REMOVED: "Removed",
};

/** The membership's state, and the account's when that is not active. */
export function ContributorBadges({
  status,
  accountStatus,
}: {
  status: ContributorStatus;
  accountStatus: StaffProfile["accountStatus"];
}) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge variant={status === "ACTIVE" ? "success" : "warning"}>
        {status === "ACTIVE" ? (
          <CircleCheckIcon aria-hidden />
        ) : (
          <BanIcon aria-hidden />
        )}
        {MEMBERSHIP_STATUS[status]}
      </Badge>
      {accountStatus !== "ACTIVE" && (
        <Badge variant="warning">
          <BanIcon aria-hidden />
          Account: {ACCOUNT_STATUS[accountStatus].toLowerCase()}
        </Badge>
      )}
    </span>
  );
}
