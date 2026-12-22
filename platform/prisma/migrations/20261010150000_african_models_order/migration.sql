-- AK1 and AK2 are listed right after Seedance 2.5, so a video default that is switched off
-- passes back to Seedance (the built-in model) rather than to an African model. Rows an
-- admin has already reordered are left as they are.
UPDATE "AiModel" SET "sortOrder" = 21, "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ak1' AND "sortOrder" = 15;
UPDATE "AiModel" SET "sortOrder" = 22, "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ak2' AND "sortOrder" = 16;
