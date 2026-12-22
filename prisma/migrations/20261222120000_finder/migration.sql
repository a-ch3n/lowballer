-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "category" TEXT,
ADD COLUMN     "comps" JSONB,
ADD COLUMN     "costs" JSONB,
ADD COLUMN     "sample" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "finder" JSONB;

-- CreateTable
CREATE TABLE "SavedSearch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyword" TEXT,
    "category" TEXT,
    "minPriceCents" INTEGER,
    "maxPriceCents" INTEGER,
    "locationText" TEXT,
    "marketplaceLocation" TEXT,
    "zip" TEXT,
    "radiusMiles" INTEGER,
    "sample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedSearch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedSearch_userId_idx" ON "SavedSearch"("userId");

-- CreateIndex
CREATE INDEX "Deal_userId_sourceUrl_idx" ON "Deal"("userId", "sourceUrl");

-- AddForeignKey
ALTER TABLE "SavedSearch" ADD CONSTRAINT "SavedSearch_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

