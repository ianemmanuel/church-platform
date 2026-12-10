/**
 * Why verification failed. `unavailable` means the verifier could not obtain
 * or use Clerk's signing keys (an operational problem, not a bad token). It
 * is still a rejection: nothing is ever accepted without a verified signature.
 */
export type VerificationFailureKind = "invalid" | "unavailable";

export class TokenRejectedError extends Error {
  readonly kind: VerificationFailureKind;
  /** Machine-readable reason for logs. Never contains the token. */
  readonly reason: string;

  constructor(kind: VerificationFailureKind, reason: string) {
    super(`Token rejected: ${reason}`);
    this.name = "TokenRejectedError";
    this.kind = kind;
    this.reason = reason;
  }
}
