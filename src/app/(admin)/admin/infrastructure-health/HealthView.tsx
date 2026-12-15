"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Activity, Bell, ChartNoAxesCombined, CircleCheck, Cloud, History, RefreshCw, Server, TriangleAlert } from "lucide-react";
import { PageTitle, Panel, PanelHead } from "@/components/dashboard/glass";

type Reading = {
  label: string; detail: string; state: "ok" | "critical" | "warning" | "paused" | "unknown";
  percent?: number; at: string;
};
type Snapshot = { checks: Record<string, Reading>; sampled_at: string | null; evaluated_at: string };
type Incident = { id: string; label: string; detail: string; severity: string; opened_at: string; resolved_at: string | null };

const groups = [
  { title: "Trading & risk", icon: Activity, keys: ["terminal", "worker", "standby", "writer", "rollover", "exposure", "cutoff"] },
  { title: "Market data", icon: ChartNoAxesCombined, keys: ["EURUSD", "USDJPY", "XAUUSD", "BTC/USD", "ETH/USD"] },
  { title: "Vercel endpoints & Supabase", icon: Cloud, keys: ["site", "auth", "data", "payments", "status"] },
  { title: "Oracle VM", icon: Server, keys: ["monitor", "cpu", "memory", "disk"] },
];
const labels = { ok: "Healthy", critical: "Critical", warning: "Warning", paused: "Paused", unknown: "Unknown" };
const colors = {
  ok: "bg-emerald-50 text-emerald-800", critical: "bg-red-50 text-red-800",
  warning: "bg-amber-50 text-amber-900", paused: "bg-slate-100 text-slate-700", unknown: "bg-zinc-100 text-zinc-700",
};
const clock = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata",
});
function stamp(value?: string | null) {
  return value ? clock.format(new Date(value)) : "Awaiting sample";
}

function Metric({ reading }: { reading: Reading }) {
  return (
    <div className="flex items-center justify-between gap-2 px-5 py-3.5 sm:px-6">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{["Website","Trading terminal"].includes(reading.label)?"Vercel · "+reading.label:reading.label}</p>
        <p className="mt-0.5 text-[13px] tabular-nums text-[var(--g-muted-ink)]">{reading.detail}</p>
        {reading.percent != null && (
          <div className="mt-2 h-1.5 max-w-64 overflow-hidden rounded-full bg-black/[.07]">
            <div className={reading.state === "ok" ? "h-full bg-emerald-700" : "h-full bg-amber-500"} style={{ width: reading.percent + "%" }} />
          </div>
        )}
      </div>
      <span className={"rounded-full px-2.5 py-1 text-[11px] font-semibold " + colors[reading.state]}>{labels[reading.state]}</span>
    </div>
  );
}

export default function HealthView({ snapshot, incidents, renderedAt }: {
  snapshot: Snapshot | null; incidents: Incident[] | null; renderedAt: number;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [time, setTime] = useState(renderedAt);
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      setTime(Date.now());
      start(() => router.refresh());
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  const now = Math.max(renderedAt, time);
  const stale = !snapshot || now - Date.parse(snapshot.evaluated_at) > 180000;
  const lost = !snapshot?.sampled_at || now - Date.parse(snapshot.sampled_at) > 180000;
  const panels = groups.map(group => ({ ...group, rows: group.keys.map(key => {
    const item = snapshot?.checks[key];
    if (!item || stale || (lost && !["monitor","writer","rollover","exposure"].includes(key) && group.title !== "Market data") || now - Date.parse(item.at) > 180000) {
      return { label: item?.label ?? key, detail: "No current data", state: "unknown" as const, at: "" };
    }
    return item;
  }) }));
  const rows = panels.flatMap(group => group.rows);
  const active = incidents?.filter(item => !item.resolved_at) ?? [];
  const issues = rows.filter(r => r.state !== "ok" && r.state !== "paused");
  const trouble = issues.length > 0 || active.length > 0 || lost || !incidents;
  const Icon = trouble ? TriangleAlert : CircleCheck;

  return (
    <div className="mx-auto max-w-6xl text-[var(--g-ink)]">
      <PageTitle lead="Infrastructure" fade="Health" lede="Updated every minute. All times are in IST.">
        <button type="button" onClick={() => start(() => router.refresh())} disabled={busy}
          className="inline-flex items-center gap-2 rounded-full bg-[#101714] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60">
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} />{busy ? "Refreshing" : "Refresh"}
        </button>
      </PageTitle>
      <section aria-live="polite" className="mb-5 rounded-[28px] bg-[#102621] p-6 text-white sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <Icon size={30} className={trouble ? "text-amber-300" : "text-[#cbfb45]"} />
            <div>
              <h2 className="text-xl font-semibold tracking-tight">{stale ? "Monitor data unavailable" : lost ? "Oracle sample overdue" : trouble ? "Needs attention" : "All active checks healthy"}</h2>
              <p className="mt-1 text-sm text-white/75">{rows.filter(r => r.state === "ok").length} healthy · {rows.filter(r => r.state === "paused").length} paused · {incidents ? active.length + " open incidents" : "Incident history unavailable"}</p>
            </div>
          </div>
          <div className="text-[13px] leading-6 text-white/80 tabular-nums">
            <p>Oracle sample · {stamp(snapshot?.sampled_at)}</p>
            <p>Database check · {stamp(snapshot?.evaluated_at)}</p>
          </div>
        </div>
        {!stale && issues.length > 0 && <p className="mt-4 border-t border-white/15 pt-4 text-sm text-amber-200">{issues.map(i => i.label).join(" · ")}</p>}
      </section>
      <div className="grid gap-5 md:grid-cols-2">
        {panels.map(group => (
          <Panel key={group.title}>
            <PanelHead title={group.title} icon={group.icon} />
            <div className="divide-y divide-black/[.06]">
              {group.rows.map(row => <Metric key={row.label} reading={row} />)}
            </div>
          </Panel>
        ))}
      </div>
      <Panel className="mt-5">
        <PanelHead title="Incident history" icon={History} sub="Open incidents first, followed by recent recoveries" />
        <div className="divide-y divide-black/[.06]">
          {!incidents?.length && <p className="p-6 text-sm text-[var(--g-muted-ink)]">{incidents ? "No incidents recorded yet." : "History unavailable. Try refreshing."}</p>}
          {incidents?.map(i => (
            <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 text-sm">
              <div><p className="font-semibold">{i.label} · {i.resolved_at ? "Recovered" : i.severity}</p><p>{i.detail}</p></div>
              <div className="text-xs leading-5 tabular-nums"><p>Opened {stamp(i.opened_at)}</p>{i.resolved_at && <p>Recovered {stamp(i.resolved_at)}</p>}</div>
            </div>
          ))}
        </div>
      </Panel>
      <div className="mt-5 flex items-start gap-3 px-2 text-[13px] leading-6 text-[var(--g-muted-ink)]">
        <Bell size={17} className="mt-1 shrink-0" />
        <p>Two failed checks trigger an admin alert. Two successful checks confirm recovery. A missing Oracle sample triggers an alert after three minutes. Quote age is measured at the database check. Core feed alerts use 45 seconds. Entry protection and open exposure use 20 seconds. Daily reset checks allow 90 seconds after 5 pm New York. Resource warnings start at 90% CPU or memory and 85% disk usage.</p>
      </div>
    </div>
  );
}
