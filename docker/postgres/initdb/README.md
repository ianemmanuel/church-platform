# PostgreSQL init scripts

Files placed here (`*.sql`, `*.sh`) are executed by the official `postgres` image
**only when the data volume is first created**. They are mounted read-only into
`/docker-entrypoint-initdb.d`.

The schema itself is owned by Prisma migrations in `packages/db`, not by these
scripts. Use this folder only for cluster-level setup that Prisma cannot express
(for example, enabling an extension that requires superuser rights).

No init scripts are needed yet.
