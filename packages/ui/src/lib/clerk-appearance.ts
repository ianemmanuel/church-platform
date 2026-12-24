/**
 * Clerk's own components, drawn with the shared design tokens. Plain data, so
 * this package needs no Clerk dependency; each app passes it to its provider.
 */
const control = {
  minHeight: "2.75rem",
  // Below 16px, iOS zooms the page when a field gets focus.
  fontSize: "1rem",
  "@media (min-width: 48rem)": { fontSize: "0.875rem" },
} as const;
const focusRing = {
  "&:focus-visible": {
    outline: "none",
    boxShadow: "0 0 0 2px var(--background), 0 0 0 5px var(--ring)",
  },
} as const;

export const clerkAppearance = {
  variables: {
    colorPrimary: "var(--primary)",
    colorPrimaryForeground: "var(--primary-foreground)",
    colorForeground: "var(--foreground)",
    colorMutedForeground: "var(--muted-foreground)",
    colorBackground: "var(--card)",
    colorInput: "var(--card)",
    colorInputForeground: "var(--foreground)",
    colorDanger: "var(--destructive)",
    colorSuccess: "var(--success)",
    colorRing: "var(--ring)",
    fontFamily: "var(--font-inter), sans-serif",
    borderRadius: "0.625rem",
  },
  elements: {
    cardBox: {
      border: "1px solid var(--border)",
      boxShadow: "var(--shadow-raised)",
    },
    headerTitle: { fontSize: "1.25rem", letterSpacing: "-0.015em" },
    headerSubtitle: { color: "var(--muted-foreground)" },
    formFieldInput: {
      ...control,
      border: "1px solid var(--input)",
      boxShadow: "none",
      "&:focus, &:focus-visible": {
        borderColor: "var(--ring)",
        boxShadow: "0 0 0 2px var(--ring)",
      },
    },
    formButtonPrimary: {
      minHeight: "2.75rem",
      fontSize: "0.875rem",
      background: "var(--primary)",
      boxShadow: "none",
      // Clerk draws a sheen over its buttons; ours are flat.
      "&::after": { display: "none" },
      ...focusRing,
    },
    socialButtonsBlockButton: {
      minHeight: "2.75rem",
      border: "1px solid var(--input)",
      boxShadow: "none",
      ...focusRing,
    },
    footerActionLink: {
      color: "var(--link)",
      fontWeight: 500,
      borderRadius: "0.25rem",
      ...focusRing,
    },
    userButtonTrigger: {
      width: "2.75rem",
      height: "2.75rem",
      justifyContent: "center",
      borderRadius: "9999px",
      ...focusRing,
    },
  },
} as const;
