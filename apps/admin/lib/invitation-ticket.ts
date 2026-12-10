/**
 * Decides what /accept-invitation shows. Pure, so it is unit-tested.
 *
 * Clerk sends invitees here (the invitation's `redirectUrl`) with
 * `__clerk_ticket` (the invitation token) and `__clerk_status`:
 *   - `sign_up`: no account yet → Clerk's <SignUp/> consumes the ticket;
 *   - `sign_in`: an account exists → Clerk's <SignIn/> consumes the ticket;
 *   - `complete`: the ticket was already used.
 * The ticket itself is never read into our code beyond "is it present";
 * Clerk's components take it from the URL and validate it (expired, revoked
 * and invalid tickets are rejected by Clerk).
 */
export type InvitationView =
  | "sign-up"
  | "sign-in"
  | "already-accepted"
  | "already-signed-in"
  | "no-invitation";

type SearchParamValue = string | string[] | undefined;

const first = (value: SearchParamValue) =>
  Array.isArray(value) ? value[0] : value;

export function invitationView(params: {
  searchParams: Record<string, SearchParamValue>;
  signedIn: boolean;
}): InvitationView {
  const status = first(params.searchParams["__clerk_status"]);
  const ticket = first(params.searchParams["__clerk_ticket"]);
  const hasTicket = typeof ticket === "string" && ticket.length > 0;

  if (status === "complete") return "already-accepted";
  // A signed-in session (possibly someone else's) must never absorb an
  // invitation meant for another person.
  if (params.signedIn) return "already-signed-in";
  if (!hasTicket) return "no-invitation";
  return status === "sign_in" ? "sign-in" : "sign-up";
}
