import type { AccountMetrics } from "@/lib/account-metrics";
import Link from "@/components/IntentLink";
import { ArrowUpRight } from "lucide-react";

type AccountSummary = {
  balance?: number | string | null;
  equity?: number | string | null;
};
const money = (n?: number | string | null) =>
  n == null
    ? "—"
    : Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function PerformanceCharts({
  account,
  metrics: m,
}: {
  account: AccountSummary;
  metrics?: AccountMetrics | null;
}) {
  const trades = m && m.totalTrades > 0 ? m : null;
  const slices = [
    { label: "Wins", count: m?.wins, color: "#64ebbc" },
    { label: "Losses", count: m?.losses, color: "#ff8d96" },
    { label: "Break even", count: m?.breakevenTrades, color: "#91a5c8" },
  ];
  return (
    <section className="ws-hero ws-outcomes">
      <h3>Trade outcomes</h3>
      <p className="ws-label">Win rate</p>
      <div className="ws-equity">
        <strong>{trades ? trades.winRate + "%" : "—"}</strong>
      </div>
      {trades ? (
        <>
          <div className="ws-bars" aria-hidden="true">
            {slices.map((s) => (
              <div
                key={s.label}
                style={{ flex: s.count, background: s.color }}
              />
            ))}
          </div>
          <div className="ws-outcome-labels">
            {slices.map((s) => (
              <span key={s.label}>
                <i style={{ background: s.color }} />
                {s.label} <b>{s.count}</b>
              </span>
            ))}
          </div>
        </>
      ) : (
        <p className="ws-sub">
          {m ? "No closed trades yet." : "Trade history unavailable."}
        </p>
      )}
      {[
        ["Balance", money(account.balance)],
        ["Equity", money(account.equity)],
        [
          "Profit factor",
          trades ? (trades.profitFactor?.toFixed(2) ?? "No loss") : "—",
        ],
      ].map(([name, value]) => (
        <p className="ws-pair" key={name}>
          {name}
          <b>{value}</b>
        </p>
      ))}
      <Link href="/dashboard/journal" className="ws-link">
        Trading journal <ArrowUpRight size={15} />
      </Link>
    </section>
  );
}
