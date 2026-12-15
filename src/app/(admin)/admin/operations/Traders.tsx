import Link from "next/link";
import { useState } from "react";
import { ist, money, type Snapshot, type Trader } from "./model";
import { panel, Metrics, input } from "./shared";
function age(when: string | null, now: string) {
  return when ? Math.max(0, Math.floor((Date.parse(now) - Date.parse(when)) / 1000)) : Infinity;
}
function stale(row: Trader, at: string) {
  return (
    row.positions.length > 0 &&
    (!["active", "funded"].includes(row.status) ||
      row.floating == null ||
      age(row.updated_at, at) > 60 ||
      row.positions.some((p) => age(p.quote, at) > 60))
  );
}
export default function Traders({ data: { rows, at } }: { data: Extract<Snapshot, { view: "traders" }> }) {
  const [search, query] = useState(""),
    [mode, filter] = useState("all"),
    [limit, show] = useState(30);
  const active = rows.filter((r) => ["active", "funded"].includes(r.status));
  const late = active.filter((r) => stale(r, at)).length;
  const live = active.filter((r) => r.positions.length && !stale(r, at));
  const filtered = rows.filter(
    (r) =>
      (mode === "all" ||
        (mode === "online" && r.seen_at) ||
        (mode === "open" && r.positions.length) ||
        (mode === "working" && r.orders.length) ||
        (mode === "stale" && stale(r, at))) &&
      [r.name, r.email, r.account, ...r.positions.map((p) => p.symbol), ...r.orders.map((o) => o.symbol)]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <Metrics
        items={[
          [
            "Online traders",
            new Set(rows.filter((r) => r.seen_at).map((r) => r.user_id)).size,
            "Visible terminal within 90 seconds",
          ],
          [
            "Open positions",
            active.reduce((n, r) => n + r.positions.length, 0),
            "Active and funded accounts",
          ],
          [
            "Floating P&L",
            late ? "Incomplete" : money(live.reduce((n, r) => n + r.floating, 0)),
            late ? late + " delayed account marks" : "Last worker equity less balance",
          ],
          ["Pending orders", active.reduce((n, r) => n + r.orders.length, 0), "Working orders"],
        ]}
      />
      <div className={panel}>
        <div className="flex items-center gap-3 flex-wrap mb-4">
          <input
            className={input + " sm:max-w-xs"}
            value={search}
            onChange={(e) => query(e.target.value)}
            aria-label="Search traders"
            placeholder="Name, email, account or symbol"
          />
          <select
            className={input + " sm:max-w-44"}
            aria-label="Show accounts"
            value={mode}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="all">All monitored</option>
            <option value="online">Online</option>
            <option value="open">Positions</option>
            <option value="working">Pending orders</option>
            <option value="stale">Delayed marks</option>
          </select>
          <span className="ml-auto text-xs">{filtered.length} accounts</span>
        </div>
        {!filtered.length && <p className="py-8 text-center text-sm">No matching accounts.</p>}
        {filtered.slice(0, limit).map((r) => (
          <article
            key={r.id}
            className="grid gap-3 py-5 border-t border-black/10 lg:grid-cols-[minmax(180px,1fr)_2fr_165px]"
          >
            <div className="min-w-0">
              <Link
                className="font-semibold text-sm hover:underline break-words"
                prefetch={false}
                href={"/admin/customers/" + r.user_id}
              >
                {r.name} ↗
              </Link>
              <p className="text-xs text-slate-500 break-all">{r.email}</p>
              <p className="mt-1 text-xs">
                {r.account} · {r.phase} · {r.status}
              </p>
              <p className={"text-xs mt-2 " + (r.seen_at ? "text-emerald-800" : "text-slate-500")}>
                {r.seen_at ? "● Online · " + age(r.seen_at, at) + "s ago" : "○ No recent signal"}
              </p>
            </div>
            <div className="space-y-2 text-xs tabular-nums">
              {r.positions.map((p, i) => (
                <div key={i} className="rounded-xl bg-black/[0.035] px-3 py-2">
                  <b className={p.side === "buy" ? "text-emerald-800" : "text-red-800"}>
                    {p.side.toUpperCase()} {p.symbol}
                  </b>{" "}
                  · {p.lots} lots @ {p.price}
                  <p className="mt-1 text-slate-600">
                    SL {p.sl ?? "—"} · TP {p.tp ?? "—"} ·{" "}
                    {p.quote ? "Quote " + age(p.quote, at) + "s ago" : "Quote unavailable"}
                  </p>
                </div>
              ))}
              {r.orders.map((o, i) => (
                <p key={i} className="bg-amber-50 px-3 py-2 rounded-xl">
                  Pending · {o.side} {o.kind} · {o.symbol} · {o.lots} lots @ {o.price}
                </p>
              ))}
              {!r.positions.length && !r.orders.length && <span>No open trades or orders</span>}
            </div>
            <div className="lg:text-right text-xs text-slate-600">
              Floating P&L
              <div
                className={
                  "text-lg font-bold " +
                  (stale(r, at) ? "text-amber-800" : r.floating < 0 ? "text-red-800" : "text-emerald-800")
                }
              >
                {r.positions.length ? money(r.floating) : "—"}
              </div>
              {r.positions.length > 0 && (
                <>
                  {stale(r, at) && <b className="block text-amber-800">Last known only</b>}
                  {ist(r.updated_at)} IST
                </>
              )}
            </div>
          </article>
        ))}
        {filtered.length > limit && (
          <button className="text-sm underline" onClick={() => show(limit + 30)}>
            Show more
          </button>
        )}
      </div>
      <p className="text-xs text-slate-600">
        Presence is an estimate. Background tabs and older terminal versions may have no signal. A quote or
        account snapshot older than 60 seconds is flagged. This screen never sends trade instructions.
      </p>
    </>
  );
}
