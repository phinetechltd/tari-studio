-- AK2 (African Kontent 2) runs on Wan 3.0, like AK1; the director's Afro-cinematic blend
-- is what sets it apart (src/lib/prompt-recipes.ts). Wan makes videos from words, from a
-- picture and from references, 2 to 30 seconds with sound. It does not change or extend
-- clips, so AK2 stops being a default for those; they go to the default editing model.
-- The label, prices, order and on/off switch an admin set are kept.
UPDATE "AiModel"
SET "family" = 'wan',
    "endpoints" = '{"video": "alibaba/wan-3.0/text-to-video", "animate": "alibaba/wan-3.0/image-to-video", "reference": "alibaba/wan-3.0/reference-to-video"}'::jsonb,
    "defaultFor" = array_remove(array_remove("defaultFor", 'edit'), 'extend'),
    "description" = CASE
      WHEN "description" = 'Tuned for Africa: vivid Afro-cinematic commercials with bold colour, rhythm and music. 4 to 30 seconds, with sound.'
        THEN 'Tuned for Africa: vivid Afro-cinematic commercials with bold colour, rhythm and music. 2 to 30 seconds, with sound.'
      ELSE "description"
    END,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'ak2';
