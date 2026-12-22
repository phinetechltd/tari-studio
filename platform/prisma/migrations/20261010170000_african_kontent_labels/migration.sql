-- AK stands for African Kontent: AK1 (African Kontent 1) and AK2 (African Kontent 2).
-- Labels an admin has already changed are left as they are.
UPDATE "AiModel" SET "label" = 'AK1 (African Kontent 1)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ak1' AND "label" = 'African K1 (AK1) Video Model';
UPDATE "AiModel" SET "label" = 'AK2 (African Kontent 2)', "updatedAt" = CURRENT_TIMESTAMP WHERE "key" = 'ak2' AND "label" = 'African K2 (AK2) Video Model';
