/**
 * Takes Clerk's "Don't have an account? Sign up" off the sign-in card, since
 * accounts here come from invitations. Presentation only: what really blocks
 * sign-up is the "Invite-only" mode of the privileged Clerk application
 * (docs/authentication.md, section 4), and the API grants an uninvited
 * account nothing either way.
 */
export const invitedOnly = {
  elements: { footerAction__signIn: { display: "none" } },
} as const;
