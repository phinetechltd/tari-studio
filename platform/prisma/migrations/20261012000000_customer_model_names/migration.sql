-- Customers see what a model does, not the provider's product name: the Studio's
-- model menu, quotes and the library use these labels. Platform admins still see
-- each model's engine (Platform admin -> AI & credits shows the family and endpoints).
-- Only labels still at their original wording change; ones an admin edited are kept.
UPDATE "AiModel" SET "label" = 'Studio Photo', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'soul-2' AND "label" = 'Soul 2';
UPDATE "AiModel" SET "label" = 'Studio Poster (clear text)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ideogram-4' AND "label" = 'Ideogram 4 (clear text)';
UPDATE "AiModel" SET "label" = 'Studio Remix (from your pictures)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'qwen-image-3' AND "label" = 'Qwen Image 3 (from your pictures)';
UPDATE "AiModel" SET "label" = 'Studio Motion', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'seedance-2.5' AND "label" = 'Seedance 2.5';
UPDATE "AiModel" SET "label" = 'Studio Cinematic', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'kling-3.0' AND "label" = 'Kling 3.0';
UPDATE "AiModel" SET "label" = 'Studio Quick', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'hailuo-2.3' AND "label" = 'Hailuo 2.3';
-- Studio Motion is the model that changes and extends clips; say so in the menu.
UPDATE "AiModel" SET "description" = '4 to 30 seconds at 720p, with sound. Also changes and extends clips.', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'seedance-2.5' AND "description" = '4 to 30 seconds at 720p, with sound.';
