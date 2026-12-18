/**
 * One-off: burns the "Made with AI" label into videos generated before labels
 * existed (18 Dec 2026), and marks them metadata.aiLabelled. Safe to rerun: it
 * skips videos already marked. Run on the server as the app user:
 *
 *   npx tsx --tsconfig scripts/tsconfig.json scripts/label-existing-videos.ts [--dry-run]
 */
import type { Prisma } from "@prisma/client";

import { db } from "../src/lib/db";
import { labelStoredVideo } from "../src/server/ai-label";

async function main() {
  const dry = process.argv.includes("--dry-run");
  const videos = await db.generatedAsset.findMany({
    where: { mediaType: "VIDEO", status: "READY", storageKey: { not: null } },
    select: { id: true, storageKey: true, metadata: true },
    orderBy: { createdAt: "asc" },
  });
  const todo = videos.filter((v) => !((v.metadata ?? {}) as { aiLabelled?: boolean }).aiLabelled && v.storageKey!.toLowerCase().endsWith(".mp4"));
  console.log(`${videos.length} ready videos, ${todo.length} without a label${dry ? " (dry run)" : ""}`);
  let ok = 0;
  let failed = 0;
  for (const v of todo) {
    if (dry) continue;
    const size = await labelStoredVideo(v.storageKey!);
    if (size === null) {
      failed += 1;
      continue;
    }
    await db.generatedAsset.update({
      where: { id: v.id },
      data: { fileSizeBytes: size, metadata: { ...((v.metadata ?? {}) as Prisma.JsonObject), aiLabelled: true } as Prisma.InputJsonObject },
    });
    ok += 1;
    if (ok % 10 === 0) console.log(`labelled ${ok}`);
  }
  console.log(`done: ${ok} labelled, ${failed} failed`);
  await db.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await db.$disconnect();
  process.exit(1);
});
