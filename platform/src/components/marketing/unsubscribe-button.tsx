"use client";

import { LoaderIcon } from "lucide-react";
import { useState } from "react";

import { callApi } from "@/components/json-form";

/** The one button on the unsubscribe page. */
export function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  if (state === "done") {
    return (
      <p className="mt-6 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success" role="status">
        Done. You will not get marketing emails from us again.
      </p>
    );
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        className="btn-primary w-full"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          setError(null);
          const r = await callApi("/api/marketing/unsubscribe", "POST", { token });
          if (r.ok) setState("done");
          else {
            setState("idle");
            setError(r.error?.message ?? "That did not work. Please try again.");
          }
        }}
      >
        {state === "busy" && <LoaderIcon className="h-4 w-4 animate-spin" />} Unsubscribe
      </button>
      {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
    </div>
  );
}
