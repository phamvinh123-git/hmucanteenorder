-- Quy định sử dụng nhà thi đấu đa năng (12/2026).
ALTER TABLE "CourtSlot" ADD COLUMN "days" INTEGER[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6];
ALTER TABLE "CourtBooking" ADD COLUMN "members" JSONB;
ALTER TABLE "CourtBooking" ADD COLUMN "checkoutPhotoId" TEXT;

CREATE TABLE "HallBlock" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HallBlock_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Violation" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "clubKey" TEXT,
  "type" TEXT NOT NULL,
  "note" TEXT,
  "bookingId" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Violation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Violation_userId_idx" ON "Violation"("userId");
CREATE INDEX "Violation_clubKey_idx" ON "Violation"("clubKey");
CREATE TABLE "HallReport" (
  "id" TEXT NOT NULL,
  "reporterId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "handledNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HallReport_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Inspection" (
  "id" TEXT NOT NULL,
  "inspectorId" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Photo" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Photo_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Setting" (
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- Mục I.2: weekdays 17:00-20:00 (3 sessions), weekends 14:00-20:00 (6 sessions), for badminton and table tennis.
-- Badminton: Tue, Wed, Thu, Sat, Sun. Table tennis: Wed, Sat, Sun.
UPDATE "Court" SET "openDays" = ARRAY[2, 3, 4, 6, 0] WHERE "kind" = 'BADMINTON';
UPDATE "Court" SET "openDays" = ARRAY[3, 6, 0] WHERE "kind" = 'TABLE_TENNIS';
INSERT INTO "CourtSlot" ("id", "courtId", "startTime", "endTime", "active", "days")
SELECT 'wk' || md5(c."id" || h.s), c."id", h.s, h.e, true, ARRAY[6, 0]
FROM "Court" c
CROSS JOIN (VALUES ('14:00', '15:00'), ('15:00', '16:00'), ('16:00', '17:00')) AS h(s, e)
WHERE c."kind" IN ('BADMINTON', 'TABLE_TENNIS')
ON CONFLICT ("courtId", "startTime") DO UPDATE SET "days" = ARRAY[6, 0], "active" = true;
