-- CreateTable
CREATE TABLE "connectivity_probes" (
    "id" UUID NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connectivity_probes_pkey" PRIMARY KEY ("id")
);
