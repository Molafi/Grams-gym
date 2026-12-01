-- Coaches: calendar (Appointment) and private trainee notes (TraineeNote). Additive only:
-- 1 new enum, 2 new tables, their indexes and two foreign keys to "User". Nothing existing is
-- altered or dropped.
--
-- Generated with
--   prisma migrate diff --from-schema-datamodel <main's schema> --to-schema-datamodel prisma/schema.prisma --script
-- and wrapped in a transaction: if any statement fails, nothing is created. Running it a second
-- time fails on the first CREATE TYPE and changes nothing.
--
-- Apply in the Neon SQL Editor (production branch), or with the DIRECT (non-pooled) connection
-- string, never with `prisma db push` (db push would also try to drop the legacy_* tables the
-- sync creates at runtime):
--   npx prisma db execute --schema prisma/schema.prisma --file prisma/changes/20261201_coach_calendar.sql

BEGIN;

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('scheduled', 'done', 'cancelled', 'no_show');

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL,
    "coach" TEXT NOT NULL,
    "userId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "title" TEXT,
    "note" TEXT,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'scheduled',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TraineeNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TraineeNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Appointment_coach_startsAt_idx" ON "Appointment"("coach", "startsAt");

-- CreateIndex
CREATE INDEX "Appointment_userId_startsAt_idx" ON "Appointment"("userId", "startsAt");

-- CreateIndex
CREATE INDEX "TraineeNote_userId_createdAt_idx" ON "TraineeNote"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TraineeNote" ADD CONSTRAINT "TraineeNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
