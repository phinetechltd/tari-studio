-- Story Studio: stories developed from an idea into a storybook, and their scenes.
CREATE TABLE "Story" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT,
    "createdById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "idea" TEXT NOT NULL,
    "genres" TEXT[],
    "structure" TEXT NOT NULL,
    "techniques" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "controls" JSONB NOT NULL,
    "format" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en-KE',
    "characterIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'DIRECTIONS',
    "error" TEXT,
    "directions" JSONB,
    "chosen" INTEGER,
    "chosenNote" TEXT,
    "book" JSONB,
    "threadId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Story_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoryScene" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "quoteMessageId" TEXT,
    "assetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoryScene_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Story_organizationId_archivedAt_updatedAt_idx" ON "Story"("organizationId", "archivedAt", "updatedAt");
CREATE INDEX "Story_brandId_idx" ON "Story"("brandId");
CREATE UNIQUE INDEX "StoryScene_storyId_position_key" ON "StoryScene"("storyId", "position");
CREATE INDEX "StoryScene_organizationId_idx" ON "StoryScene"("organizationId");

ALTER TABLE "Story" ADD CONSTRAINT "Story_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Story" ADD CONSTRAINT "Story_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Story" ADD CONSTRAINT "Story_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Story" ADD CONSTRAINT "Story_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "StudioThread"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StoryScene" ADD CONSTRAINT "StoryScene_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "Story"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoryScene" ADD CONSTRAINT "StoryScene_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
