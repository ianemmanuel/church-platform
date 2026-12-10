import clerkNext from "@clerk/eslint-plugin/next";

/**
 * Requires every App Router resource (page, layout, template, default, route
 * handler, Server Function) under `protectedFolders` to call
 * `await auth.protect()` (or an equivalent check) itself. Proxy matchers are
 * not relied on for access control (Clerk Core 3 guidance).
 *
 * The rule checks *that* a resource is protected (signed in vs signed out),
 * not *who* may access it: authorization lives in the API.
 *
 * @param {{ protected: string[], public?: string[] }} folders
 * @returns {import("eslint").Linter.Config[]}
 */
export function clerkAuthProtection(folders) {
  return [
    {
      plugins: { "@clerk/next": clerkNext },
      rules: {
        "@clerk/next/require-auth-protection": [
          "error",
          { protected: folders.protected, public: folders.public ?? [] },
        ],
      },
    },
  ];
}
