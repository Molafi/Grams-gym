-- Security: shared rate-limit counters (model RateLimit). Additive only: 1 new table and its
-- index. Nothing existing is altered or dropped.
--
-- Until this has run, the site keeps working: lib/rate-limit.ts falls back to per-server
-- counters (the old behaviour). Running it a second time fails on CREATE TABLE and changes nothing.
--
-- Apply in the Neon SQL Editor (production branch), or with the DIRECT (non-pooled) connection
-- string, never with `prisma db push` (db push would also try to drop the legacy_* tables the
-- sync creates at runtime):
--   npx prisma db execute --schema prisma/schema.prisma --file prisma/changes/20261203_rate_limit.sql

BEGIN;

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RateLimit_resetAt_idx" ON "RateLimit"("resetAt");

COMMIT;
