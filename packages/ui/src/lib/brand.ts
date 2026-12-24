/**
 * The church's identity, in one place. To rename the church, change `name`;
 * to replace the logo, change `BrandMark` in components/brand.tsx.
 */
export const BRAND = {
  name: "The Temple",
  /** Under the name in the public header and footer. */
  publicLabel: "Church",
  /** Under the name in the administration app. */
  adminLabel: "Admin",
} as const;
