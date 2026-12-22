"use client";

import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import { Badge, EmptyState, SectionTitle, formatDateTime, timeAgo } from "@/components/ui";
import { API_KEY_SCOPE_LABELS, type ApiKeyScope, type ApiKeyView } from "@/lib/api-key-scopes";

function CopyField({ value, label, multiline }: { value: string; label: string; multiline?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      // The text is selectable; the person can copy it by hand.
    }
  }
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className="text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
        <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {done ? "Copied" : "Copy"}
        </button>
      </div>
      {multiline ? (
        <pre className="select-all overflow-x-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface p-3 text-xs leading-relaxed">{value}</pre>
      ) : (
        <code className="block select-all break-all rounded-lg border border-line bg-surface px-3 py-2 text-sm">{value}</code>
      )}
    </div>
  );
}

export function ApiKeysPanel(props: { initialKeys: ApiKeyView[]; allInOrg: boolean; baseUrl: string; productName: string; canGenerate: boolean }) {
  const [keys, setKeys] = useState(props.initialKeys);
  const [fresh, setFresh] = useState<{ token: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ApiKeyScope>("FULL");
  const [expiry, setExpiry] = useState("0");
  const [tab, setTab] = useState<"claude" | "claude-code" | "cursor" | "curl">("claude");

  const live = keys.filter((k) => !k.revokedAt);
  const revoked = keys.filter((k) => k.revokedAt);
  const mcpUrl = `${props.baseUrl}/api/mcp`;
  const keyShown = fresh?.token ?? "tsk_YOUR_KEY";

  async function create() {
    setPending(true);
    setError(null);
    const res = await callApi<{ key: ApiKeyView; token: string }>("/api/account/api-keys", "POST", {
      name,
      scope,
      expiresInDays: expiry === "0" ? null : Number(expiry),
    });
    setPending(false);
    if (!res.ok || !res.data) return setError(res.error?.message ?? "Could not make the key.");
    setKeys((prev) => [res.data!.key, ...prev]);
    setFresh({ token: res.data.token, name: res.data.key.name });
    setName("");
  }

  async function revoke(k: ApiKeyView) {
    if (!window.confirm(`Revoke "${k.name}"? Anything using it stops working at once.`)) return;
    const res = await callApi<{ key: ApiKeyView }>(`/api/account/api-keys/${k.id}`, "DELETE");
    if (!res.ok || !res.data) return setError(res.error?.message ?? "Could not revoke the key.");
    setKeys((prev) => prev.map((x) => (x.id === k.id ? res.data!.key : x)));
    if (fresh && k.name === fresh.name) setFresh(null);
  }

  const snippets: Record<typeof tab, { title: string; help: string; code: string }> = {
    claude: {
      title: "Claude Desktop",
      help: "Settings → Developer → Edit Config, then add this under mcpServers and restart Claude. Replace the key with yours.",
      code: JSON.stringify(
        {
          mcpServers: {
            [props.productName.toLowerCase().replace(/\s+/g, "-")]: {
              command: "npx",
              args: ["-y", "mcp-remote", mcpUrl, "--header", `Authorization: Bearer ${keyShown}`],
            },
          },
        },
        null,
        2,
      ),
    },
    "claude-code": {
      title: "Claude Code",
      help: "Run this once in a terminal. Claude Code then has the tools in every session.",
      code: `claude mcp add --transport http ${props.productName.toLowerCase().replace(/\s+/g, "-")} ${mcpUrl} --header "Authorization: Bearer ${keyShown}"`,
    },
    cursor: {
      title: "Cursor, Windsurf, other MCP clients",
      help: "Any client that supports remote MCP servers over HTTP: give it the URL and the Authorization header.",
      code: JSON.stringify({ mcpServers: { [props.productName.toLowerCase().replace(/\s+/g, "-")]: { url: mcpUrl, headers: { Authorization: `Bearer ${keyShown}` } } } }, null, 2),
    },
    curl: {
      title: "REST API",
      help: `Call ${props.baseUrl}/api/v1 with the same header. The full description is at /api/v1/openapi.json.`,
      code: [
        `curl ${props.baseUrl}/api/v1/me -H "Authorization: Bearer ${keyShown}"`,
        "",
        `curl ${props.baseUrl}/api/v1/brands -H "Authorization: Bearer ${keyShown}"`,
      ].join("\n"),
    },
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section className="card p-5" aria-labelledby="new-key">
          <SectionTitle id="new-key">Make a key</SectionTitle>
          <div className="space-y-4">
            <div>
              <label htmlFor="key-name" className="label">
                What will use it
              </label>
              <input id="key-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Claude Desktop, Zapier, our website…" maxLength={80} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="key-scope" className="label">
                  What it may do
                </label>
                <select id="key-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value as ApiKeyScope)}>
                  {(Object.keys(API_KEY_SCOPE_LABELS) as ApiKeyScope[]).map((s) => (
                    <option key={s} value={s}>
                      {API_KEY_SCOPE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="key-expiry" className="label">
                  Stops working after
                </label>
                <select id="key-expiry" className="input" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                  <option value="0">Never (until revoked)</option>
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="365">1 year</option>
                </select>
              </div>
            </div>
            <button type="button" className="btn-primary" disabled={pending || name.trim().length < 2} onClick={create}>
              <KeyRound className="mr-1.5 inline h-4 w-4" />
              {pending ? "Making…" : "Make the key"}
            </button>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </div>

          {fresh ? (
            <div role="status" className="mt-5 rounded-xl border border-success/40 bg-success/10 p-4">
              <p className="mb-3 text-sm">
                <strong>Copy this key now.</strong> It is shown once; we keep only a fingerprint of it.
              </p>
              <CopyField label={`Key for ${fresh.name}`} value={fresh.token} />
            </div>
          ) : null}
        </section>

        <section className="card p-5" aria-labelledby="your-keys">
          <SectionTitle id="your-keys">{props.allInOrg ? "Keys in this team" : "Your keys"}</SectionTitle>
          {live.length === 0 ? (
            <EmptyState title="No keys yet">Make one above to connect an AI assistant or your own software.</EmptyState>
          ) : (
            <ul className="divide-y divide-wash/[0.08]">
              {live.map((k) => (
                <li key={k.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {k.name}
                      <Badge tone={k.scope === "READ" ? "info" : "neutral"}>{k.scope === "READ" ? "Read only" : "Read and write"}</Badge>
                    </p>
                    <p className="text-xs text-muted">
                      <code>{k.hint}</code>
                      {props.allInOrg ? ` · ${k.owner.name}` : ""} · made {formatDateTime(k.createdAt)}
                      {k.lastUsedAt ? ` · last used ${timeAgo(k.lastUsedAt)}` : " · never used"}
                      {k.expiresAt ? ` · expires ${formatDateTime(k.expiresAt)}` : ""}
                    </p>
                  </div>
                  <button type="button" className="btn-danger shrink-0" onClick={() => revoke(k)}>
                    <Trash2 className="mr-1 inline h-4 w-4" />
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
          {revoked.length > 0 ? (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted">Revoked in the last 30 days ({revoked.length})</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {revoked.map((k) => (
                  <li key={k.id}>
                    {k.name} · <code>{k.hint}</code> · revoked {formatDateTime(k.revokedAt)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      </div>

      <div className="space-y-6">
        <section className="card p-5" aria-labelledby="connect">
          <SectionTitle id="connect">Connect an AI assistant</SectionTitle>
          <p className="mb-4 text-sm text-muted">
            {props.productName} is an <strong>MCP server</strong>: Claude, Cursor and other assistants that speak the Model Context Protocol get tools to list your brands and products, describe an ad, read the quote, generate it and post it. Pick your tool, make a key above, and paste.
          </p>
          <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Where to connect">
            {(Object.keys(snippets) as Array<typeof tab>).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={tab === t ? "btn-primary !px-3 !py-1.5 text-sm" : "btn-quiet !px-3 !py-1.5 text-sm"}>
                {snippets[t].title}
              </button>
            ))}
          </div>
          <p className="mb-3 text-sm text-muted">{snippets[tab].help}</p>
          <CopyField label={snippets[tab].title} value={snippets[tab].code} multiline />
          {!fresh ? <p className="mt-2 text-xs text-muted">Make a key and it is filled in here for you.</p> : null}
          <div className="mt-4">
            <CopyField label="MCP server address" value={mcpUrl} />
          </div>
        </section>

        <section className="card p-5" aria-labelledby="what">
          <SectionTitle id="what">What an assistant can do with it</SectionTitle>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Read your brands, products, characters, templates, campaigns, leads, connected accounts, posts and tasks.</li>
            {props.canGenerate ? <li>Open a Studio project, describe an ad, read the quote and its credits, change length, shape or model, and generate. Credits are only spent at Generate.</li> : null}
            <li>Add brands, products, campaigns and content tasks, and schedule posts to connected accounts.</li>
            <li>Never: connect social accounts, approve content, manage people, buy credits or change settings. Those stay with signed-in people.</li>
          </ul>
          <p className="mt-3 text-sm text-muted">
            Each key may make 300 requests a minute. Everything a key does is recorded in the audit trail under your name.
          </p>
        </section>
      </div>
    </div>
  );
}
