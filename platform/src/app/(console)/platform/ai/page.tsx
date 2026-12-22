import { AlertTriangle, Coins, Cpu, Hourglass, MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Hint } from "@/components/hints/hint";
import { Pagination } from "@/components/pagination";
import { EmptyState, Notice, PageHeader, SectionTitle, StatCard, TableWrap } from "@/components/ui";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { FAMILIES, secondsLabel } from "@/lib/generation-models";
import { pageRequest } from "@/lib/pagination";
import { requirePlatform } from "@/lib/session";
import { hasPrice } from "@/lib/ai-models";
import { formatLedger, isLedgerKey, LEDGERS, type LedgerKey } from "@/lib/provider-ledgers";
import { budgetPercent, getBudget, getBytePlusPrices, lowLevelFor, monthlyBudgetFor, monthStartEAT, PROVIDER, providerBalance } from "@/server/ai-credits";
import { higgsfieldUsage } from "@/server/higgsfield-usage";
import { textPricesRaw } from "@/server/ai-prices";
import { listModels } from "@/server/ai-models";
import { recentLedgerMoves, usageReport } from "@/server/ai-usage";
import { getPricing } from "@/server/pricing-store";

import { BudgetForm, BytePlusPricesForm, CreditMoves, ModelRow, TextPricesForm, type ModelRowView } from "./ai-controls";
import { BytePlusAccount } from "./byteplus-account";
import { bytePlusBillingConfigured, bytePlusBillingSnapshot } from "@/server/byteplus-billing";
import { GenerationSwitch, type GenerationPlatform } from "./generation-switch";

export const metadata: Metadata = { title: "AI & credits" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeZone: "Africa/Nairobi" });
const n1 = (v: number) => v.toLocaleString("en-KE", { maximumFractionDigits: 1 });

/**
 * Platform admin → AI & credits: which platform renders pictures and video (Higgsfield or
 * BytePlus), the platform's Higgsfield balance (recorded here, since Higgsfield has no balance
 * API) checked against Higgsfield's own usage report, alert levels, the model catalogue
 * customers choose from, and where the spend goes.
 */
export default async function AiCreditsPage({ searchParams }: { searchParams: Promise<{ movesPage?: string; ledger?: string }> }) {
  await requirePlatform();
  const { movesPage, ledger: asked } = await searchParams;
  // Which platform's balance and reports to show: the one asked for, else the one in use.
  const askedKey = asked?.toUpperCase();
  const ledger: LedgerKey = isLedgerKey(askedKey) ? askedKey : env().GENERATION_PROVIDER === "byteplus" ? "BYTEPLUS" : "HIGGSFIELD";
  const spec = LEDGERS[ledger];
  const isHf = ledger === "HIGGSFIELD";
  const since = new Date(Date.now() - 30 * 86_400_000);
  const monthStart = monthStartEAT();
  const [balance, otherBalance, budget, models, report, movesListing, pricing, observed, reported, ledgerMonth, unpriced, bpPrices] = await Promise.all([
    providerBalance(ledger),
    providerBalance(isHf ? "BYTEPLUS" : "HIGGSFIELD"),
    getBudget(),
    listModels({ force: true }),
    usageReport(30, new Date(), ledger),
    recentLedgerMoves(pageRequest(movesPage, 15), ledger),
    getPricing(),
    db.generatedAsset.groupBy({
      by: ["modelKey"],
      where: { status: "READY", providerMilliCredits: { not: null }, createdAt: { gte: since } },
      _sum: { providerMilliCredits: true, durationSeconds: true },
      _count: { _all: true },
    }),
    // Higgsfield's own count this month, to check the ledger against (BytePlus has no usage API).
    isHf ? higgsfieldUsage(monthStart) : Promise.resolve(null),
    db.providerCreditLedger.aggregate({ where: { provider: PROVIDER, kind: "USAGE", createdAt: { gte: monthStart } }, _sum: { usdMicros: true }, _count: { _all: true } }),
    // Finished Higgsfield renders this month that never got a cost (so never reduced the balance).
    db.generatedAsset.count({
      where: {
        status: "READY",
        readyAt: { gte: monthStart },
        providerMilliCredits: null,
        externalRequestId: { not: null },
        NOT: [{ externalRequestId: { startsWith: "sim_" } }, { externalRequestId: { startsWith: "bp" } }],
      },
    }),
    getBytePlusPrices(),
  ]);
  const [bpConfigured, bpSnapshot] = isHf ? [false, null] : await Promise.all([bytePlusBillingConfigured(), bytePlusBillingSnapshot()]);
  const recordedUsd = -(ledgerMonth._sum.usdMicros ?? 0) / 1_000_000;
  const moves = movesListing.items;
  const prices = await textPricesRaw();
  // Every text model seen in the last 30 days, and any the admin priced before.
  const priceRows = Array.from(new Set([...report.text.map((t) => t.model), ...Object.keys(prices)]))
    .filter((m) => m && !m.startsWith("fixtures"))
    .map((model) => ({ model, listed: hasPrice(model), inputUsdPerMTok: prices[model]?.inputUsdPerMTok ?? null, outputUsdPerMTok: prices[model]?.outputUsdPerMTok ?? null }));
  const e = env();
  const live = e.GENERATION_PROVIDER !== "simulator";
  const onBytePlus = e.GENERATION_PROVIDER === "byteplus";
  const usdToKes = pricing.conversion?.usdToKes ?? 130;
  const obs = new Map(observed.map((o) => [o.modelKey ?? "", o]));

  const rows: ModelRowView[] = models.map((m) => {
    const spec = FAMILIES[m.family];
    const o = obs.get(m.key);
    const perUnit =
      o && o._count._all > 0
        ? spec.media === "IMAGE"
          ? (o._sum.providerMilliCredits ?? 0) / 1000 / o._count._all
          : (o._sum.durationSeconds ?? 0) > 0
            ? (o._sum.providerMilliCredits ?? 0) / 1000 / ((o._sum.durationSeconds ?? 0) / pricing.videoStepSeconds)
            : null
        : null;
    return {
      key: m.key,
      label: m.label,
      familyName: spec.name,
      media: spec.media,
      modes: Object.keys(m.endpoints) as ModelRowView["modes"],
      enabled: m.enabled,
      defaultFor: m.defaultFor,
      creditsPerImage: m.creditsPerImage,
      creditsPerStep: m.creditsPerStep,
      listRate: spec.media === "IMAGE" ? pricing.imageCredits : pricing.videoCreditsPerStep,
      providerMilliCreditsHint: m.providerMilliCreditsHint,
      observedProviderCredits: perUnit,
      creditValueCents: pricing.creditValueCents,
      description: m.description,
      limits: spec.media === "IMAGE" ? `${spec.resolution}, ${spec.aspects?.join(" · ")}` : `${secondsLabel(spec.seconds)}, ${spec.resolution}${spec.sound ? ", sound" : ""}`,
    };
  });

  const monthly = monthlyBudgetFor(budget, ledger);
  const lowLevel = lowLevelFor(budget, ledger);
  const monthPct = budgetPercent(balance.usedThisMonthCredits, monthly);
  const amount = (v: number) => formatLedger(v, ledger);
  const textMonth = report.daily.slice(-new Date(Date.now() + 3 * 3_600_000).getUTCDate()).reduce((n, d) => n + d.textUsd, 0);
  const textPct = budgetPercent(textMonth, budget.textMonthlyUsd);
  const low = lowLevel !== null && balance.hasTopUps && balance.credits < lowLevel;
  const maxDay = Math.max(1, ...report.daily.map((d) => d.providerCredits));

  return (
    <>
      <PageHeader
        title="AI & credits"
        subtitle="Which platform renders pictures and video, each platform's balance and spend (Higgsfield in credits, BytePlus in dollars), alert levels, the models customers can choose, and where the spend goes."
        actions={
          <a href={spec.consoleUrl} target="_blank" rel="noreferrer" className="btn-quiet">
            {spec.label} console
          </a>
        }
      />

      <Hint id="platform.ai" title="Keep this balance honest">
        Neither platform has a balance API, so record each top-up here. Every finished render subtracts what it cost: Higgsfield&apos;s estimate, or BytePlus&apos;s reported usage at your rates. Use “Match the console” below whenever a platform&apos;s own balance differs.
      </Hint>

      <GenerationSwitch
        current={e.GENERATION_PROVIDER as GenerationPlatform}
        keys={{ higgsfield: Boolean(e.HF_CREDENTIALS?.includes(":")), byteplus: Boolean(e.BYTEPLUS_API_KEY) }}
        showSimulator={process.env.NODE_ENV !== "production" || e.GENERATION_PROVIDER === "simulator"}
        bytePlusModels={{ image: e.BYTEPLUS_IMAGE_MODEL, video: e.BYTEPLUS_VIDEO_MODEL }}
        fallback={e.GENERATION_FALLBACK === "on"}
      />

      {!live ? (
        <Notice tone="info" title="Generation is on the simulator">
          Renders use sample media and record simulated costs. Choose Higgsfield or BytePlus and add its key in{" "}
          <Link href="/settings" className="underline">
            Settings
          </Link>{" "}
          to spend real credits.
        </Notice>
      ) : onBytePlus ? (
        <Notice tone="info" title="Generation runs on BytePlus ModelArk">
          New renders go to Seedream (pictures) and Seedance (video). Each finished render is costed from what BytePlus reports (a picture, or the video&apos;s output tokens) at the rates under Alerts, and drawn from the BytePlus balance.
        </Notice>
      ) : null}
      <nav className="mt-6 flex flex-wrap items-center gap-2" aria-label="Balance and reports for">
        {(["HIGGSFIELD", "BYTEPLUS"] as const).map((k) => {
          const on = k === ledger;
          const b = k === ledger ? balance : otherBalance;
          return (
            <Link
              key={k}
              href={`/platform/ai?ledger=${k.toLowerCase()}`}
              aria-current={on ? "page" : undefined}
              className={`rounded-full border px-4 py-1.5 text-sm transition-colors ${on ? "border-primary bg-primary/15 text-ink" : "border-line text-muted hover:text-ink"}`}
            >
              {LEDGERS[k].label} · {formatLedger(b.credits, k)}
              {k === (e.GENERATION_PROVIDER === "byteplus" ? "BYTEPLUS" : e.GENERATION_PROVIDER === "higgsfield" ? "HIGGSFIELD" : null) ? <span className="ml-1 text-xs text-primary">in use</span> : null}
            </Link>
          );
        })}
      </nav>

      {low ? (
        <Notice tone="warning" title={`${spec.label} ${spec.unit === "usd" ? "balance is" : "credits are"} below your alert level`}>
          About {amount(balance.credits)} left against an alert level of {amount(lowLevel!)}. Top up on {spec.console}, then record it below.
        </Notice>
      ) : null}
      {isHf && unpriced > 0 ? (
        <Notice tone="warning" title={`${unpriced} Higgsfield render${unpriced === 1 ? "" : "s"} this month never reduced the balance`}>
          They finished without a cost estimate, so the recorded balance is too high. Compare with Higgsfield&apos;s count below and use “Match the Higgsfield console” to correct it.
        </Notice>
      ) : null}
      {!balance.hasTopUps ? (
        <Notice tone="warning" title={`No ${spec.label} top-ups recorded yet`}>
          The balance below counts usage only. Record what your {spec.label} account holds (as a top-up) so alerts work.
        </Notice>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={`${spec.label} balance (recorded)`} value={amount(balance.credits)} hint={balance.lastTopUpAt ? `Last top-up ${dateFmt.format(new Date(balance.lastTopUpAt))}` : "Record your first top-up below"} icon={<Coins className="h-4 w-4" />} />
        <StatCard
          label="Used this month"
          value={amount(balance.usedThisMonthCredits)}
          hint={monthPct !== null ? `${monthPct}% of the ${amount(monthly!)} budget` : "No monthly budget set"}
          icon={<Cpu className="h-4 w-4" />}
        />
        {spec.expires ? (
          <StatCard
            label="Expiring in 30 days"
            value={amount(balance.expiringSoonCredits)}
            hint={balance.nextExpiry ? `Next on ${dateFmt.format(new Date(balance.nextExpiry))}` : "Nothing expiring soon"}
            icon={<Hourglass className="h-4 w-4" />}
          />
        ) : (
          <StatCard
            label="Rates"
            value={`US$${bpPrices.imageUsd} a picture`}
            hint={`US$${bpPrices.videoUsdPerMTok} per million video tokens${bpPrices.custom ? "" : " (starting values)"}`}
            icon={<Hourglass className="h-4 w-4" />}
          />
        )}
        <StatCard
          label="Text AI this month"
          value={`US$${textMonth.toFixed(2)}`}
          hint={textPct !== null ? `${textPct}% of the US$${budget.textMonthlyUsd!.toFixed(2)} budget` : "Claude / NVIDIA, no budget set"}
          icon={<MessageSquareText className="h-4 w-4" />}
        />
      </div>

      {!isHf ? <BytePlusAccount configured={bpConfigured} snapshot={bpSnapshot} /> : null}

      {isHf && reported ? (
      <section className="card mt-6 p-5" aria-labelledby="hf-usage">
        <h2 id="hf-usage" className="font-semibold">
          Higgsfield&apos;s own count this month
        </h2>
        {reported.usage ? (
          <>
            <p className="mt-1 text-sm text-muted">
              Higgsfield reports <strong className="text-wash">US${reported.usage.usd.toFixed(2)}</strong> for {reported.usage.generations} finished generation
              {reported.usage.generations === 1 ? "" : "s"}; this ledger recorded <strong className="text-wash">US${recordedUsd.toFixed(2)}</strong> for {ledgerMonth._count._all}.
              {Math.abs(reported.usage.usd - recordedUsd) >= Math.max(0.5, reported.usage.usd * 0.05)
                ? ` That is US$${Math.abs(reported.usage.usd - recordedUsd).toFixed(2)} ${reported.usage.usd > recordedUsd ? "more than recorded: the balance is too high" : "less than recorded"}. Higgsfield's report can lag a few hours; if the gap stays, match the console.`
                : " They agree."}
            </p>
            {reported.usage.byModel.length ? (
              <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                {reported.usage.byModel.slice(0, 8).map((m) => (
                  <li key={m.model} className="flex justify-between gap-3 rounded-lg bg-black/20 px-3 py-1.5">
                    <span className="truncate text-muted">{m.model}</span>
                    <span className="shrink-0">
                      {m.generations} · US${m.usd.toFixed(2)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">{reported.error}</p>
        )}
      </section>
      ) : null}

      <section className="mt-10" aria-labelledby="models">
        <SectionTitle id="models">Models customers can choose</SectionTitle>
        <p className="-mt-2 mb-4 max-w-3xl text-sm text-muted">
          Switch a model on to offer it in the Studio; the default for each mode is what a quote starts with. A model without its own rate costs the price list&apos;s ({pricing.imageCredits} credits an image, {pricing.videoCreditsPerStep} per started {pricing.videoStepSeconds} s of video). Margin compares what customers pay at the pay-as-you-go rate with Higgsfield&apos;s cost at about US$0.075 a credit.
        </p>
        <TableWrap>
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="px-4 py-2 font-medium">Model</th>
                <th className="px-4 py-2 font-medium">Offered</th>
                <th className="px-4 py-2 font-medium">Default for</th>
                <th className="px-4 py-2 font-medium">Customer price</th>
                <th className="px-4 py-2 text-right font-medium">Higgsfield cost</th>
                <th className="px-4 py-2 text-right font-medium">Margin</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <ModelRow key={m.key} model={m} usdToKes={usdToKes} />
              ))}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section className="mt-10" aria-labelledby="balance">
        <SectionTitle id="balance">{spec.label} top-ups and adjustments</SectionTitle>
        <CreditMoves ledger={ledger} />
        {moves.length ? (
          <div className="mt-4">
            <TableWrap>
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th className="px-4 py-2 font-medium">When</th>
                    <th className="px-4 py-2 font-medium">What</th>
                    <th className="px-4 py-2 text-right font-medium">{spec.unit === "usd" ? "US$" : "Credits"}</th>
                    <th className="px-4 py-2 font-medium">Expires / left</th>
                    <th className="px-4 py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2 text-muted">{dateFmt.format(new Date(m.createdAt))}</td>
                      <td className="px-4 py-2">{m.kind === "TOPUP" ? "Top-up" : m.kind === "ADJUST" ? "Adjustment" : "Expired"}{m.by ? <span className="text-xs text-muted"> · {m.by}</span> : null}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${m.credits < 0 ? "text-red-300" : ""}`}>{m.credits > 0 ? "+" : ""}{spec.unit === "usd" ? m.credits.toFixed(2) : n1(m.credits)}{m.usd !== null && spec.unit !== "usd" ? <span className="block text-xs text-muted">US${n1(m.usd)}</span> : null}</td>
                      <td className="px-4 py-2 text-muted">{m.expiresAt ? `${dateFmt.format(new Date(m.expiresAt))}${m.remaining !== null ? ` · ${n1(m.remaining)} left` : ""}` : "—"}</td>
                      <td className="px-4 py-2 text-muted">{m.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <Pagination page={movesListing.page} pages={movesListing.pages} total={movesListing.total} pageSize={movesListing.pageSize} basePath="/platform/ai" param="movesPage" noun={["record", "records"]} />
          </div>
        ) : null}
      </section>

      <section className="mt-10" aria-labelledby="alerts">
        <SectionTitle id="alerts">Alerts</SectionTitle>
        <BudgetForm budget={budget} />
        <BytePlusPricesForm prices={bpPrices} />
        <TextPricesForm rows={priceRows} />
        <p className="mt-2 text-xs text-muted">
          Who gets alerted and how is set in{" "}
          <Link href="/platform/notifications" className="underline">
            Notifications
          </Link>
          . SMS goes to admins who added a mobile number in their{" "}
          <Link href="/account" className="underline">
            profile
          </Link>
          .
        </p>
      </section>

      <section className="mt-10" aria-labelledby="usage">
        <SectionTitle id="usage">Usage, last 30 days</SectionTitle>
        {report.totals.generations === 0 && report.text.length === 0 ? (
          <EmptyState title="No AI usage yet">Finished generations and AI writing show up here.</EmptyState>
        ) : (
          <>
            <div className="card p-5">
              <p className="text-sm text-muted">
                {report.totals.generations.toLocaleString("en-KE")} finished generations: customers paid {report.totals.customerCredits.toLocaleString("en-KE")} credits; {spec.label} charged about {amount(report.totals.providerCredits)}
                {isHf && report.totals.providerUsd ? ` (US$${report.totals.providerUsd.toFixed(2)})` : ""}. Text AI cost US${report.totals.textUsd.toFixed(2)}.
              </p>
              <div className="mt-4 flex h-28 items-end gap-[3px]" role="img" aria-label={`${spec.label} spend per day over the last 30 days`}>
                {report.daily.map((d) => (
                  <div key={d.day} className="group relative flex-1">
                    <div className="w-full rounded-t bg-primary/70 group-hover:bg-primary" style={{ height: `${Math.max(2, (d.providerCredits / maxDay) * 100)}%` }} />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white group-hover:block">
                      {d.day}: {amount(d.providerCredits)} · US${d.textUsd.toFixed(2)} text
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <TableWrap>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-muted">
                      <th className="px-4 py-2 font-medium">By model</th>
                      <th className="px-4 py-2 text-right font-medium">Made</th>
                      <th className="px-4 py-2 text-right font-medium">Failed</th>
                      <th className="px-4 py-2 text-right font-medium">Customer credits</th>
                      <th className="px-4 py-2 text-right font-medium">{spec.label} cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.models.map((m) => (
                      <tr key={m.modelKey} className="border-b border-line last:border-0">
                        <td className="px-4 py-2">{models.find((x) => x.key === m.modelKey)?.label ?? m.modelKey}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{m.generations}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-muted">{m.failed}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{m.customerCredits.toLocaleString("en-KE")}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{amount(m.providerCredits)}</td>
                      </tr>
                    ))}
                    {report.text.map((t) => (
                      <tr key={t.model} className="border-b border-line last:border-0">
                        <td className="px-4 py-2">
                          {t.model} <span className="text-xs text-muted">text</span>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{t.calls}</td>
                        <td className="px-4 py-2 text-right text-muted">—</td>
                        <td className="px-4 py-2 text-right text-muted">—</td>
                        <td className="px-4 py-2 text-right tabular-nums">US${t.usd.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
              <TableWrap>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-muted">
                      <th className="px-4 py-2 font-medium">By organisation</th>
                      <th className="px-4 py-2 text-right font-medium">Renders</th>
                      <th className="px-4 py-2 text-right font-medium">{spec.label} cost</th>
                      <th className="px-4 py-2 text-right font-medium">Text AI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.organizations.map((o) => (
                      <tr key={o.organizationId} className="border-b border-line last:border-0">
                        <td className="px-4 py-2">
                          <Link href={`/platform/orgs/${o.organizationId}`} className="text-primary underline-offset-2 hover:underline">
                            {o.name}
                          </Link>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{o.generations}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{amount(o.providerCredits)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">US${o.textUsd.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </div>
          </>
        )}
      </section>

      <p className="mt-8 flex items-start gap-2 text-xs text-muted">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        Neither platform charges for failed, blocked or cancelled requests, so only finished renders are counted. Every organisation draws on these balances; generation keys are platform-managed and cannot be entered per agency.
      </p>
    </>
  );
}
