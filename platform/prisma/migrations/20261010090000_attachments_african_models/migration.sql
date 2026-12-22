-- Studio attachments (pictures, MP4 clips and WAV audio sent to the model as references),
-- and the models they and the African models (AK1, AK2) need.

-- CreateTable
CREATE TABLE "StudioAttachment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudioAttachment_threadId_createdAt_idx" ON "StudioAttachment"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "StudioAttachment_organizationId_idx" ON "StudioAttachment"("organizationId");

-- AddForeignKey
ALTER TABLE "StudioAttachment" ADD CONSTRAINT "StudioAttachment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioAttachment" ADD CONSTRAINT "StudioAttachment_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "StudioThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The models attachments and the African models need (docs.higgsfield.ai, 10 Oct 2026).
--   ak1           Wan 3.0, tuned by the prompt director for African scenes, people, language and accents
--   ak2           Seedance 2.5 with the director's Afro-cinematic blend
--   ideogram-4    pictures with sharp, correctly spelled text
--   qwen-image-3  a new picture from one to three attached pictures (faces and products kept)
-- Rows that already exist are left as they are (an admin may have changed them).
INSERT INTO "AiModel" ("key", "label", "provider", "family", "mediaType", "endpoints", "enabled", "defaultFor", "description", "sortOrder", "updatedAt") VALUES
  ('ak1', 'African K1 (AK1) Video Model', 'HIGGSFIELD', 'wan', 'VIDEO',
   '{"video": "alibaba/wan-3.0/text-to-video", "animate": "alibaba/wan-3.0/image-to-video", "reference": "alibaba/wan-3.0/reference-to-video"}', true, ARRAY[]::TEXT[],
   'Tuned for Africa: real local scenes, people, language and accents, in a grounded documentary style. 2 to 30 seconds, with sound.', 15, CURRENT_TIMESTAMP),
  ('ak2', 'African K2 (AK2) Video Model', 'HIGGSFIELD', 'seedance', 'VIDEO',
   '{"video": "bytedance/seedance-2.5/text-to-video", "animate": "bytedance/seedance-2.5/image-to-video", "reference": "bytedance/seedance-2.5/reference-to-video", "edit": "bytedance/seedance-2.5/video-edit", "extend": "bytedance/seedance-2.5/video-extend"}', true, ARRAY[]::TEXT[],
   'Tuned for Africa: vivid Afro-cinematic commercials with bold colour, rhythm and music. 4 to 30 seconds, with sound.', 16, CURRENT_TIMESTAMP),
  ('ideogram-4', 'Ideogram 4 (clear text)', 'HIGGSFIELD', 'ideogram', 'IMAGE',
   '{"image": "ideogram/v4.0", "image-edit": "ideogram/v4.0"}', true, ARRAY[]::TEXT[],
   'Posters and ads with sharp, correctly spelled headlines, prices and contacts.', 12, CURRENT_TIMESTAMP),
  ('qwen-image-3', 'Qwen Image 3 (from your pictures)', 'HIGGSFIELD', 'qwen', 'IMAGE',
   '{"image-edit": "alibaba/qwen-image-3/edit"}', true, ARRAY['image-edit'],
   'A new picture from one to three of your pictures, keeping faces and products.', 14, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Seedance 2.5 also serves the new video workflows: references (pictures, clips, audio) and video edit.
UPDATE "AiModel"
SET "endpoints" = "endpoints"::jsonb || '{"reference": "bytedance/seedance-2.5/reference-to-video", "edit": "bytedance/seedance-2.5/video-edit"}'::jsonb,
    "defaultFor" = ARRAY(SELECT DISTINCT unnest("defaultFor" || ARRAY['reference', 'edit']::TEXT[])),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'seedance-2.5' AND NOT ("endpoints"::jsonb ? 'reference');
