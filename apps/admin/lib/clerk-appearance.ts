/** Clerk's own components, drawn with the shared design tokens. */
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
} as const;
