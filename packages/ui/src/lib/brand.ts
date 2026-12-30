/**
 * The church's identity, in one place. To rename the church, change `name` and
 * `initials`; to replace the logo, change `BrandMark` in components/brand.tsx.
 */
export const BRAND = {
  name: "Fountain of Restoring Destinies",
  /** The wordmark, and the short name where the full one does not fit. */
  initials: "FORD",
  /** Under the initials in the administration app. */
  adminLabel: "Admin",
} as const;
