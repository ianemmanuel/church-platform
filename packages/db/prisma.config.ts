import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

// The Prisma CLI does not load .env files itself. For local development the
// connection string lives in the repository root `.env` (next to
// docker-compose.yml). Variables already present in the environment (CI,
// deployment) take precedence, because loadEnvFile never overwrites them.
const rootEnvFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Read lazily: `prisma generate` does not need a database connection.
    url: process.env["DATABASE_URL"] ?? "",
  },
});
