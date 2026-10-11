-- Undoes 20261012000000_customer_model_names: customers keep seeing every model under
-- its own name (Soul 2, Ideogram 4, Qwen Image 3, Seedance 2.5, Kling 3.0, Hailuo 2.3).
-- Only the engines behind AK1 and AK2 stay hidden. Labels an admin set since are kept.
UPDATE "AiModel" SET "label" = 'Soul 2', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'soul-2' AND "label" = 'Studio Photo';
UPDATE "AiModel" SET "label" = 'Ideogram 4 (clear text)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ideogram-4' AND "label" = 'Studio Poster (clear text)';
UPDATE "AiModel" SET "label" = 'Qwen Image 3 (from your pictures)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'qwen-image-3' AND "label" = 'Studio Remix (from your pictures)';
UPDATE "AiModel" SET "label" = 'Seedance 2.5', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'seedance-2.5' AND "label" = 'Studio Motion';
UPDATE "AiModel" SET "label" = 'Kling 3.0', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'kling-3.0' AND "label" = 'Studio Cinematic';
UPDATE "AiModel" SET "label" = 'Hailuo 2.3', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'hailuo-2.3' AND "label" = 'Studio Quick';
UPDATE "AiModel" SET "description" = '4 to 30 seconds at 720p, with sound.', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'seedance-2.5' AND "description" = '4 to 30 seconds at 720p, with sound. Also changes and extends clips.';
