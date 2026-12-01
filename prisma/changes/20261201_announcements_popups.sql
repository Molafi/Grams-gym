-- Announcements, pop-up ads and member announcements (admin → Announcements). Additive only:
-- 1 new enum, 2 new values for "BannerPlacement" (popup, account) and 3 new columns on
-- "Banner" with defaults, so every existing banner keeps working as before. Nothing is dropped.
--
-- Generated with
--   prisma migrate diff --from-schema-datamodel <main's schema> --to-schema-datamodel prisma/schema.prisma --script
-- and wrapped in a transaction (PostgreSQL 12+ allows adding enum values inside one, and they
-- aren't used in it). Running it a second time fails on the first CREATE TYPE and changes nothing.
--
-- Apply in the Neon SQL Editor (production branch), or with the DIRECT (non-pooled) connection
-- string, never with `prisma db push` (db push would also try to drop the legacy_* tables the
-- sync creates at runtime):
--   npx prisma db execute --schema prisma/schema.prisma --file prisma/changes/20261201_announcements_popups.sql

BEGIN;

-- CreateEnum
CREATE TYPE "BannerAudience" AS ENUM ('everyone', 'members', 'non_members');

-- AlterEnum
ALTER TYPE "BannerPlacement" ADD VALUE 'popup';
ALTER TYPE "BannerPlacement" ADD VALUE 'account';

-- AlterTable
ALTER TABLE "Banner" ADD COLUMN     "audience" "BannerAudience" NOT NULL DEFAULT 'everyone',
ADD COLUMN     "pages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "style" JSONB;

COMMIT;
