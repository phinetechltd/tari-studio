"use client";

import { BellOff, BellRing, LoaderIcon, Send, Smartphone, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { callApi } from "@/components/json-form";
import { formatDateTime } from "@/components/ui";
import { currentPushSubscription, disablePush, enablePush, pushAvailability, type PushAvailability } from "@/lib/pwa-client";

import { InstallAppButton } from "./install-app";

interface Device {
  id: string;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  endpoint: string;
}

type Message = { ok: boolean; text: string } | null;

/**
 * Profile → Notifications → On this phone. Turns push on or off for the browser
 * in hand, sends a test, and lists every phone or browser that gets this
 * person's notifications (each can be removed from here).
 */
export function PushSettings() {
  const [availability, setAvailability] = useState<PushAvailability | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState<"on" | "off" | "test" | string | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const load = useCallback(async () => {
    setAvailability(pushAvailability());
    const sub = await currentPushSubscription().catch(() => null);
    setEndpoint(sub?.endpoint ?? null);
    const r = await callApi<{ devices: Device[] }>("/api/push/subscriptions", "GET");
    if (r.ok && r.data) setDevices(r.data.devices);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // On here only when the server also knows this browser (it may have been removed from another device).
  const onHere = endpoint !== null && devices.some((d) => d.endpoint === endpoint);

  const turnOn = async () => {
    setBusy("on");
    setMessage(null);
    const r = await enablePush();
    setBusy(null);
    setMessage(r.ok ? { ok: true, text: "Notifications are on for this phone. Send a test to see one." } : { ok: false, text: r.message });
    await load();
  };

  const turnOff = async () => {
    setBusy("off");
    setMessage(null);
    await disablePush();
    setBusy(null);
    setMessage({ ok: true, text: "Notifications are off for this phone. Everything still shows on the bell." });
    await load();
  };

  const test = async () => {
    setBusy("test");
    setMessage(null);
    const r = await callApi("/api/push/test", "POST");
    setBusy(null);
    setMessage(r.ok ? { ok: true, text: "Sent. It should arrive within a few seconds." } : { ok: false, text: r.error?.message ?? "Could not send a test. Please try again." });
  };

  const remove = async (d: Device) => {
    setBusy(d.id);
    setMessage(null);
    if (d.endpoint === endpoint) await disablePush();
    else await callApi("/api/push/subscriptions", "DELETE", { endpoint: d.endpoint });
    setBusy(null);
    await load();
  };

  return (
    <div className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary" aria-hidden>
          <BellRing className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Notifications on this phone</p>
          <p className="text-sm text-muted">Hear when a video is ready, a payment lands or someone needs you, even with the app closed. Every bell notification also comes here.</p>
        </div>
      </div>

      {availability === null ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <LoaderIcon className="h-4 w-4 animate-spin" aria-hidden /> Checking this phone…
        </p>
      ) : availability === "install-first" ? (
        <div className="space-y-3 text-sm text-muted">
          <p>On iPhone and iPad, notifications work from the app on your Home Screen. Add it, open it from the new icon, and turn notifications on here.</p>
          <InstallAppButton className="btn-primary">
            <Smartphone className="h-4 w-4" aria-hidden /> Add to Home Screen
          </InstallAppButton>
        </div>
      ) : availability === "unsupported" ? (
        <p className="text-sm text-muted">This browser cannot show notifications. Chrome, Edge, Firefox and Samsung Internet can, and so can Safari once the app is on your Home Screen.</p>
      ) : availability === "blocked" ? (
        <p className="text-sm text-muted">Notifications are blocked for this site. Open your browser&apos;s site settings (the icon beside the address), allow notifications, then come back here.</p>
      ) : onHere ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => void test()}>
            {busy === "test" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send a test
          </button>
          <button type="button" className="btn-quiet" disabled={busy !== null} onClick={() => void turnOff()}>
            {busy === "off" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <BellOff className="h-4 w-4" />} Turn off on this phone
          </button>
        </div>
      ) : (
        <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => void turnOn()}>
          {busy === "on" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Turn on notifications
        </button>
      )}

      {message && (
        <p className={message.ok ? "text-sm text-success" : "text-sm text-danger"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}

      {devices.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Getting your notifications</p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <Smartphone className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ink">
                    {d.label ?? "Phone or browser"}
                    {d.endpoint === endpoint ? <span className="ml-2 text-xs font-medium text-primary">This device</span> : null}
                  </p>
                  <p className="text-xs text-muted">
                    Added {formatDateTime(d.createdAt)}
                    {d.lastUsedAt ? ` · last notified ${formatDateTime(d.lastUsedAt)}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-danger disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => void remove(d)}
                  aria-label={`Stop notifications on ${d.label ?? "this device"}`}
                  title="Stop notifications here"
                >
                  {busy === d.id ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
