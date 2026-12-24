import type { MeResponse } from "@repo/types";
import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { Badge } from "@repo/ui/components/badge";
import { BanIcon, CircleCheckIcon } from "lucide-react";
import { ManageSignIn, SessionCheck } from "@/components/account-controls";
import { Card, Page } from "@/components/admin-ui";
import { ACCOUNT_STATUS, initials, ROLE_NAMES } from "@/lib/format";
import { PERMISSION_TEXT } from "@/lib/permissions";

const ROLE_TEXT = {
  SUPER_ADMIN: "You look after the whole platform and can do everything here.",
  PASTOR:
    "You lead the church site. The platform administrator decides what your appointment includes.",
  CONTRIBUTOR: "You write sermons. The Pastor decides what you may do.",
} as const;

/** Who is signed in and what they may do. Shows only the caller's own data. */
export function AccountView({ me }: { me: MeResponse }) {
  const { name, accountStatus, roles, permissions } = me;
  const active = accountStatus === "ACTIVE";

  return (
    <Page
      title="Your account"
      intro="Your role, what you can do here, and your sign-in details."
    >
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card title="Profile">
          <div className="flex items-center gap-4">
            <Avatar aria-hidden className="size-14">
              <AvatarFallback className="bg-primary text-lg font-semibold text-primary-foreground">
                {initials(name)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1.5">
              <p className="truncate text-lg leading-tight font-semibold">
                {name ?? "(no name)"}
              </p>
              <p className="flex flex-wrap gap-1.5">
                {roles.map((role) => (
                  <Badge key={role} variant="info">
                    {ROLE_NAMES[role]}
                  </Badge>
                ))}
                <Badge variant={active ? "success" : "warning"}>
                  {active ? (
                    <CircleCheckIcon aria-hidden />
                  ) : (
                    <BanIcon aria-hidden />
                  )}
                  {ACCOUNT_STATUS[accountStatus]}
                </Badge>
              </p>
            </div>
          </div>
          <div className="space-y-3 border-t pt-4 text-sm leading-relaxed text-muted-foreground">
            <p>
              Change your name, email address, password or signed-in devices.
            </p>
            <ManageSignIn />
          </div>
        </Card>

        <Card title="What you can do" className="xl:col-span-2">
          {roles.length === 0 ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              You have no role yet. The platform administrator appoints the
              Pastor, and the Pastor invites Contributors.
            </p>
          ) : (
            roles.map((role) => (
              <p
                key={role}
                className="text-sm leading-relaxed text-muted-foreground"
              >
                {ROLE_TEXT[role]}
              </p>
            ))
          )}
          {permissions.length > 0 && (
            <ul className="grid gap-x-8 gap-y-4 border-t pt-5 text-sm sm:grid-cols-2">
              {permissions.map((permission) => (
                <li key={permission} className="flex gap-3">
                  <CircleCheckIcon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-success"
                  />
                  <span>
                    <span className="block font-medium">
                      {PERMISSION_TEXT[permission].label}
                    </span>
                    <span className="mt-0.5 block leading-relaxed text-muted-foreground">
                      {PERMISSION_TEXT[permission].detail}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Having trouble?">
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          If pages will not load or changes are refused, check that the server
          still accepts your sign-in. This changes nothing.
        </p>
        <SessionCheck />
      </Card>
    </Page>
  );
}
