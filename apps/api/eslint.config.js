import { nodeConfig } from "@repo/config/eslint/node";

export default [
  ...nodeConfig,
  // HTTP code reaches the Pastor office, invitations and Contributor
  // memberships only through the permission-checked administration service.
  {
    files: ["src/http/**/*.ts"],
    ignores: ["src/http/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/pastor/pastor-appointments.js",
                "**/invitations/invitations.js",
                "**/contributors/contributor-memberships.js",
                "**/cli/super-admin-grant.js",
              ],
              message:
                "Use the authorized administration service (src/authorization/administration.ts).",
            },
          ],
        },
      ],
    },
  },
  // Phase 5 routes never touch the database: services own every query.
  {
    files: ["src/http/routes/{member,plans,notes,community,engagement}.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@repo/db",
              allowTypeImports: true,
              message: "Routes call services; services own database access.",
            },
          ],
        },
      ],
    },
  },
];
