"use client";
import { phaseLabel } from "@/lib/phase-label";
import { useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Layers3,
  Plus,
  Wallet,
  ChartNoAxesCombined,
  NotebookPen,
  CalendarDays,
  Calculator,
  HandCoins,
} from "lucide-react";
import Link from "@/components/IntentLink";
import { terminalLink } from "@/lib/terminal-link";

type Account = {
  id: string;
  created_at?: string | null;
  status?: string | null;
  phase?: string | null;
  label?: string | null;
  terminal_account_id?: string | null;
  starting_balance?: number | string | null;
  equity?: number | string | null;
  tpp_platforms?: { name?: string | null } | null;
};
const money = (n: Account["equity"]) =>
  n == null || !Number.isFinite(+n)
    ? "—"
    : Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
const phase = (a: Account) => phaseLabel(a.phase);
const status = (a: Account) => a.status || "unknown";
const code = (a: Account) => "#" + a.id.slice(0, 8).toUpperCase();
const groups = ["All", "Ongoing", "Passed", "Funded", "Other"];
function category(a: Account) {
  return (
    ({ active: 1, passed: 2, funded: 3 } as Record<string, number>)[
      status(a)
    ] ?? 4
  );
}
function Badge({ account }: { account: Account }) {
  return (
    <span className="ws-badge" data-status={status(account)}>
      {status(account).replaceAll("_", " ")}
    </span>
  );
}

function Waves() {
  return (
    <svg
      className="ws-waves"
      aria-hidden="true"
      viewBox="0 0 580 285"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="silk" x1="10%" y1="50%" x2="100%" y2="26%">
          <stop stopColor="#67cdda" stopOpacity="0" />
          <stop offset=".48" stopColor="#6edacc" stopOpacity=".35" />
          <stop offset=".78" stopColor="#beffb5" stopOpacity=".85" />
          <stop offset="1" stopColor="#f4ffdb" />
        </linearGradient>
        <linearGradient id="fold" x2="0" y2="1">
          <stop stopColor="#dfffaa" stopOpacity=".8" />
          <stop offset=".62" stopColor="#60ecbf" stopOpacity=".16" />
          <stop offset="1" stopColor="#8c9fff" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <path
        fill="url(#fold)"
        d="M20 290 C240 230 345 365 465 115 S630 45 660 80 L630 305Z"
      />
      <path
        fill="url(#fold)"
        opacity=".65"
        d="M10 270 C290 370 370 60 495 118 S640 206 656 12 L630 305Z"
      />
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={`M -10 ${255 + i * 2} C 270 ${385 - i * 3},350 ${55 + i * 9},495 ${118 - i * 3} S640 ${206 - i * 7} 656 12`}
          stroke="url(#silk)"
          fill="none"
          strokeWidth={i % 10 ? ".72" : "1.4"}
          opacity={1 - i * 0.018}
        />
      ))}
    </svg>
  );
}

const shortcuts = [
  { title: "Trade journal", href: "/dashboard/journal", icon: NotebookPen },
  { title: "Position sizing", href: "/dashboard/tools", icon: Calculator },
  {
    title: "Economic calendar",
    href: "/dashboard/calendar",
    icon: CalendarDays,
  },
  { title: "Payouts", href: "/dashboard/payouts", icon: HandCoins },
];

export function ActiveAccounts({
  accounts = [],
  loading = false,
  totalPayouts,
}: {
  accounts?: Account[];
  loading?: boolean;
  totalPayouts: number | null;
}) {
  const [filter, setFilter] = useState(0);
  const [selected, pick] = useState("");
  const a =
    accounts.find((x) => x.id === selected) ??
    accounts.find((x) => [1, 3].includes(category(x))) ??
    accounts[0];
  const counts = groups.map((_, i) =>
    i ? accounts.filter((x) => category(x) === i).length : accounts.length,
  );
  const visible = accounts.filter((x) => !filter || category(x) === filter);
  const change =
    a?.equity != null && a.starting_balance != null && +a.starting_balance > 0
      ? (+a.equity / +a.starting_balance - 1) * 100
      : null;
  return (
    <div className="ws-home">
      <div className="ws-title">
        <h2>Account overview</h2>
        <Link href="/dashboard/insights" className="ws-link">
          <ChartNoAxesCombined size={16} /> Trader insights{" "}
          <ArrowUpRight size={14} />
        </Link>
      </div>
      {loading ? (
        <div role="status" className="ws-box ws-empty">
          Loading accounts…
        </div>
      ) : (
        <>
          <div className="ws-split">
            <section className="ws-hero">
              <Waves />
              {a ? (
                <>
                  <div className="ws-hero-top">
                    <label className="ws-switch">
                      <Layers3 size={16} />
                      {code(a)}
                      <ChevronDown size={15} />
                      <select
                        value={a.id}
                        aria-label="Select trading account"
                        onChange={(e) => pick(e.target.value)}
                      >
                        {accounts.map((x) => (
                          <option key={x.id} value={x.id}>
                            {code(x)} · {money(x.starting_balance)} · {phase(x)}{" "}
                            · {status(x)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Badge account={a} />
                  </div>
                  <p className="ws-label">Current equity</p>
                  <div className="ws-equity">
                    <strong>{money(a.equity)}</strong>
                    {change != null && Number.isFinite(change) && (
                      <span
                        title="Change from starting balance"
                        className={change < 0 ? "down" : ""}
                      >
                        {change > 0 ? "+" : ""}
                        {change.toFixed(2)}%
                      </span>
                    )}
                  </div>
                  <p className="ws-sub">
                    Starting balance {money(a.starting_balance)} <span>·</span>{" "}
                    <span className="capitalize">{phase(a)}</span>
                  </p>
                  <div className="ws-actions">
                    <a
                      className="ws-button"
                      href={terminalLink(a.terminal_account_id)}
                      target="_blank"
                      rel="noopener"
                    >
                      Open terminal <ArrowUpRight size={16} />
                    </a>
                    <Link
                      className="ws-button secondary"
                      href={"/dashboard/account/" + a.id}
                    >
                      View metrics <ChevronRight size={15} />
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <h3>Choose your first account</h3>
                  <p className="ws-sub">
                    Compare programmes, trading objectives and account sizes.
                  </p>
                  <Link className="ws-button" href="/dashboard/new-challenge">
                    <Plus size={16} /> New account
                  </Link>
                </>
              )}
            </section>
            <section className="ws-box ws-distribution">
              <h3>Account breakdown</h3>
              <div className="ws-breakdown">
                <div className="ws-ring">
                  <svg viewBox="0 0 120 120" aria-hidden="true">
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke="var(--ws-line)"
                      strokeWidth="10"
                    />
                    {counts.slice(1).map((n, i) => {
                      if (!n) return null;
                      const preceding = counts
                        .slice(1, i + 1)
                        .reduce((sum, count) => sum + count, 0);
                      const start = (preceding / counts[0]) * 100;
                      const length = (n / counts[0]) * 100;
                      return (
                        <circle
                          key={i}
                          cx="60"
                          cy="60"
                          r="52"
                          fill="none"
                          stroke={`var(--ws-${i + 1})`}
                          pathLength={100}
                          strokeDasharray={`${length - Math.min(length / 5, length === 100 ? 0 : 1)} 100`}
                          strokeDashoffset={-start}
                          strokeWidth={10}
                          transform="rotate(-90 60 60)"
                        />
                      );
                    })}
                  </svg>
                  <div>
                    <strong>{counts[0]}</strong>
                    <small>Accounts</small>
                  </div>
                </div>
                <div className="ws-legend">
                  {groups.slice(1).map((g, i) => (
                    <div key={g}>
                      <i style={{ background: `var(--ws-${i + 1})` }} />
                      {g}
                      <b>{counts[i + 1]}</b>
                    </div>
                  ))}
                </div>
              </div>
              <Link href="/dashboard/payouts" className="ws-total">
                <Wallet size={16} />
                Total payouts <b>{money(totalPayouts)}</b>
                <ChevronRight size={15} />
              </Link>
            </section>
          </div>
          <nav className="desk-shortcuts" aria-label="Quick actions">
            {shortcuts.map(({ title, href, icon: Icon }) => (
              <Link key={href} href={href}>
                <span>
                  <Icon size={17} strokeWidth={1.9} />
                </span>
                {title}
                <ChevronRight size={14} aria-hidden="true" />
              </Link>
            ))}
          </nav>
          {a && (
            <section className="ws-box ws-list">
              <div className="ws-rowhead">
                <h3>Trading accounts</h3>
                <div className="ws-tabs">
                  {groups.map(
                    (g, i) =>
                      (i !== 4 || counts[i] > 0 || filter === i) && (
                        <button
                          key={g}
                          aria-pressed={filter === i}
                          onClick={() => setFilter(i)}
                        >
                          {g}
                        </button>
                      ),
                  )}
                </div>
              </div>
              <div className="ws-account ws-columns">
                <span>Account</span>
                <span>Phase</span>
                <span>Starting balance</span>
                <span>Equity</span>
                <span>Status</span>
                <span>Actions</span>
              </div>
              {visible.map((x) => (
                <div
                  key={x.id}
                  className="ws-account"
                  data-selected={a.id === x.id}
                >
                  <button
                    type="button"
                    onClick={() => pick(x.id)}
                    aria-pressed={a.id === x.id}
                  >
                    <b>{x.label || code(x)}</b>
                    <small>
                      {x.tpp_platforms?.name || "TPP"} ·{" "}
                      {x.created_at
                        ? new Date(x.created_at).toLocaleDateString("en-US", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </small>
                  </button>
                  <span className="capitalize">{phase(x)}</span>
                  <span data-key="Starting balance">
                    {money(x.starting_balance)}
                  </span>
                  <b data-key="Equity">{money(x.equity)}</b>
                  <Badge account={x} />
                  <div>
                    <Link href={"/dashboard/account/" + x.id}>Metrics</Link>
                    <a
                      aria-label={"Open terminal " + code(x)}
                      title="Open terminal"
                      href={terminalLink(x.terminal_account_id)}
                      target="_blank"
                      rel="noopener"
                    >
                      <ArrowUpRight size={16} />
                    </a>
                  </div>
                </div>
              ))}
              {!visible.length && (
                <p className="ws-empty">No accounts in this category.</p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
