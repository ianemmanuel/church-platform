/** Contracts for signed-in members (public application). */

export interface MemberMeResponse {
  /** The name shown with the member's comments; null until they choose one. */
  displayName: string | null;
  /** From their sign-up; only ever returned to the member themselves. */
  firstName: string | null;
}
