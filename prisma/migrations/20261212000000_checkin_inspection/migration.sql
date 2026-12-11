-- AlterTable
ALTER TABLE "CourtBooking" ADD COLUMN     "checkoutAt" TIMESTAMP(3),
ADD COLUMN     "checkinPhotoId" TEXT,
ADD COLUMN     "checkinAt" TIMESTAMP(3),
ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "Inspection" ADD COLUMN     "area" TEXT,
ADD COLUMN     "condition" TEXT;
