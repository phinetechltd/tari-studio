import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { TaskStatusButtons } from "@/components/content/task-status-buttons";
import { Badge, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { can } from "@/lib/rbac";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Task" };
export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, "success" | "neutral" | "warning" | "danger"> = {
  DRAFT: "neutral",
  IN_REVIEW: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  PUBLISHED: "success",
  ARCHIVED: "neutral",
};

const PRIORITY_TONE: Record<string, "success" | "neutral" | "warning" | "danger"> = {
  LOW: "neutral",
  MEDIUM: "neutral",
  HIGH: "warning",
  URGENT: "danger",
};

/** One task on its own page: what it is, who has it, and the workflow buttons (the board's drag, as buttons). */
export default async function ContentTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { principal, organizationId } = await requirePermission("content:read");
  const { id } = await params;

  const task = await db.contentTask.findFirst({
    where: { id, organizationId },
    include: {
      brand: { select: { id: true, name: true, brandNumber: true } },
      creator: { select: { name: true, email: true } },
      assignee: { select: { name: true, email: true } },
      _count: { select: { submissions: true, comments: true } },
    },
  });

  if (!task) notFound();

  const canWrite = can(principal, "task:write");
  const statusLabel = (task.status.charAt(0) + task.status.slice(1).toLowerCase()).replace(/_/g, " ");

  const actions = [
    <Link key="board" href="/app/content" className="btn-quiet">
      Board
    </Link>,
    <Link key="list" href="/app/content/list" className="btn-quiet">
      All tasks
    </Link>,
    ...(canWrite
      ? [
          <Link key="new" href="/app/content/new" className="btn-primary">
            + New task
          </Link>,
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={task.title}
        subtitle={`${task.taskNumber} · ${task.contentType}`}
        actions={actions}
        back={{ href: "/app/content", label: "Back to board" }}
      />
      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[task.status] ?? "neutral"}>{statusLabel}</Badge>
        <Badge tone={PRIORITY_TONE[task.priority] ?? "neutral"}>{task.priority}</Badge>
        {task.targetPlatform ? <Badge>{task.targetPlatform}</Badge> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Description</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">
              {task.description?.trim() ? task.description : "No description provided."}
            </p>
          </section>

          <section className="card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">AI Brief</h2>
            {task.aiBrief ? (
              <pre className="mt-2 overflow-auto rounded-lg bg-wash/[0.04] p-3 text-xs leading-relaxed text-ink">
                {JSON.stringify(task.aiBrief, null, 2)}
              </pre>
            ) : (
              <p className="mt-2 text-sm text-muted">No AI brief attached.</p>
            )}
          </section>

          {canWrite && (
            <section className="card p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Workflow</h2>
              <div className="mt-3">
                <TaskStatusButtons taskId={task.id} status={task.status} />
              </div>
            </section>
          )}
        </div>

        <div className="space-y-4">
          <section className="card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Brand</h2>
            <div className="mt-2">
              <Link href={`/app/brands/${task.brand.id}`} className="text-primary underline">
                {task.brand.name}
              </Link>
              <p className="text-xs text-muted font-mono">{task.brand.brandNumber}</p>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">People</h2>
            <dl className="mt-2 space-y-2 text-sm">
              <div>
                <dt className="text-muted">Created by</dt>
                <dd className="text-ink">{task.creator?.name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted">Assignee</dt>
                <dd className="text-ink">{task.assignee?.name ?? "Unassigned"}</dd>
              </div>
            </dl>
          </section>

          <section className="card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Details</h2>
            <dl className="mt-2 space-y-2 text-sm">
              <div>
                <dt className="text-muted">Due</dt>
                <dd className="text-ink whitespace-nowrap">
                  {task.dueAt
                    ? new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeZone: "Africa/Nairobi" }).format(new Date(task.dueAt))
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Comments</dt>
                <dd className="text-ink">{task._count.comments}</dd>
              </div>
              <div>
                <dt className="text-muted">Submissions</dt>
                <dd className="text-ink">{task._count.submissions}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
