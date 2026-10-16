import { friendlyStatus } from "@/lib/friendly-errors";

/** Posts a file upload to one of our routes and reads the { ok, data | error } envelope. */
export async function uploadForm<T>(url: string, form: FormData): Promise<{ ok: boolean; data?: T; error?: string; code?: string }> {
  try {
    const res = await fetch(url, { method: "POST", body: form, credentials: "same-origin" });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; error?: { code?: string; message?: string } } | null;
    if (res.ok && json?.ok) return { ok: true, data: json.data };
    return { ok: false, error: json?.error?.message ?? friendlyStatus(res.status), code: json?.error?.code };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}
