-- The Studio's prompt director and memory:
--   StudioThread.context / memory: a project's last pickers and what has been decided so far
--   GenerationFeedback: thumbs up/down, reasons and favourites on finished results
--   BrandMemoryNote: what the Studio keeps in mind for a brand (learned from feedback, or written by the team)
--   AssistantThread.summary: a rolling summary of chat messages older than the ones sent each turn

-- AlterTable
ALTER TABLE "AssistantThread" ADD COLUMN     "summary" TEXT,
ADD COLUMN     "summaryThroughAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StudioThread" ADD COLUMN     "context" JSONB,
ADD COLUMN     "memory" TEXT;

-- CreateTable
CREATE TABLE "GenerationFeedback" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" TEXT,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "kept" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GenerationFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandMemoryNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandMemoryNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GenerationFeedback_organizationId_createdAt_idx" ON "GenerationFeedback"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GenerationFeedback_assetId_userId_key" ON "GenerationFeedback"("assetId", "userId");

-- CreateIndex
CREATE INDEX "BrandMemoryNote_brandId_source_idx" ON "BrandMemoryNote"("brandId", "source");

-- CreateIndex
CREATE INDEX "BrandMemoryNote_organizationId_idx" ON "BrandMemoryNote"("organizationId");

-- AddForeignKey
ALTER TABLE "GenerationFeedback" ADD CONSTRAINT "GenerationFeedback_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationFeedback" ADD CONSTRAINT "GenerationFeedback_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "GeneratedAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GenerationFeedback" ADD CONSTRAINT "GenerationFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandMemoryNote" ADD CONSTRAINT "BrandMemoryNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandMemoryNote" ADD CONSTRAINT "BrandMemoryNote_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandMemoryNote" ADD CONSTRAINT "BrandMemoryNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

