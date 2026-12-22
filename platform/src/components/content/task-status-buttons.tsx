"use client";

import { LoaderIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";

const STEPS = [
  { status: "DRAFT", label: "Draft" },
  { status: "IN_REVIEW", label: "In review" },
  { status: "APPROVED", label: "Approved" },
  { status: "REJECTED", label: "Rejected" },
  { status: "PUBLISHED", label: "Published" },
  { status: "ARCHIVED", label: "Archive" },
] as const;

/** Moves a task through the workflow from its own page, the same way dragging it on the board does. */
export function TaskStatusButtons({ taskId, status }: { taskId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const move = async (next: string) => {
    if (next === "ARCHIVED" && !window.confirm("Archive this task? It leaves the board but stays in All tasks.")) return;
    setBusy(next);
    setError(null);
    const res = await callApi(`/api/content/${taskId}`, "PATCH", { status: next });
    setBusy(null);
    if (!res.ok) {
      setError(res.error?.message ?? "Could not change the status.");
      return;
    }
    router.refresh();
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Move this task">
        {STEPS.map((s) => (
          <button
            key={s.status}
            type="button"
            disabled={busy !== null || status === s.status}
            aria-pressed={status === s.status}
            onClick={() => void move(s.status)}
            className={status === s.status ? "btn-primary min-h-[36px] px-3 text-xs" : "btn-quiet min-h-[36px] px-3 text-xs"}
          >
            {busy === s.status && <LoaderIcon className="h-3.5 w-3.5 animate-spin" />}
            {s.label}
            {status === s.status ? " (now)" : ""}
          </button>
        ))}
      </div>
      {error && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
