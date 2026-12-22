import type { Metadata } from "next";

import { PageHeader } from "@/components/ui";
import { requirePlatform } from "@/lib/session";
import { queueOverview } from "@/server/queue-admin";

import { QueueBoard } from "./queue-board";

export const metadata: Metadata = { title: "Tasks & schedules" };
export const dynamic = "force-dynamic";

/** Platform admin -> Tasks & schedules: the worker's queue, generations by stage, model slots and the Autopilot schedule. */
export default async function QueuePage() {
  await requirePlatform();
  const initial = await queueOverview();
  return (
    <>
      <PageHeader title="Tasks & schedules" subtitle="What the worker is running, what waits and when, how full each model is, and anything that failed." />
      <QueueBoard initial={initial} />
    </>
  );
}
