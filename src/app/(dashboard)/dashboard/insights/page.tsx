import Link from "next/link";
import { redirect } from "next/navigation";
import { phaseLabel } from "@/lib/phase-label";
import { getVerifiedUserId } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { checkPayout } from "@/lib/payouts";
import { badges, factor, winRate, health, insight, money, type Metrics } from "@/lib/trader-insights";
import { PageTitle, Panel, Stat, btn, field } from "@/components/dashboard/glass";
import { Share } from "./Share";
import { Countdown } from "./Countdown";

export const dynamic="force-dynamic"
export const metadata = { title: "Trader insights" };
const muted = "text-xs leading-5 text-[var(--g-muted-ink)]";
const title = "text-lg font-semibold mb-3";
function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <div className="my-4">
      <p className="text-sm">{label}</p>
      <div className="mt-2 rounded-full h-2 bg-black/10 overflow-hidden">
        <div
          className="h-full bg-emerald-500 rounded-full"
          style={{ width: Math.min(100, Math.max(0, (value / total) * 100)) + "%" }}
        />
      </div>
    </div>
  );
}
export default async function Insights({
  searchParams,
}: {
  searchParams: Promise<{ account?: string; month?: string }>;
}) {
  const user = await getVerifiedUserId();
  if (!user) redirect("/login");
  const params = await searchParams;
  const { data: accounts, error } = await supabaseAdmin
    .from("accounts")
    .select("id,label,status,phase")
    .eq("user_id", user)
    .order("created_at", { ascending: false });
  if (error) return <p>Account list unavailable. Refresh to retry.</p>;
  const selected =
    accounts?.find((x) => x.id === params.account) ??
    accounts?.find((x) => ["active", "funded"].includes(x.status)) ??
    accounts?.[0];
  if (!selected)
    return (
      <PageTitle lead="Trader" fade="insights" lede="Your first account will appear here when it is issued." />
    );
  const now = new Date();
  const ny = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hourCycle: "h23",
    hour: "2-digit",
  }).formatToParts(now);
  const part = (k: string) => Number(ny.find((x) => x.type === k)?.value);
  const tradingDate = new Date(Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") + 7));
  const month =
    params.month && /^20\d\d-(0[1-9]|1[0-2])$/.test(params.month)
      ? params.month
      : tradingDate.toISOString().slice(0, 7);
  const first = new Date(month + "-01T00:00:00Z");
  const adjacent = (n: number) =>
    new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1)).toISOString().slice(0, 7);
  const dayCount = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const id = selected.id;
  const [result, sharing, payout] = await Promise.all([
    supabaseAdmin.rpc("trader_metrics", { p_user: user, p_account: id, p_month: month + "-01" }),
    supabaseAdmin.from("performance_links").select("token").eq("user_id", user).eq("account_id", id).maybeSingle(),
    selected.phase === "funded" ? checkPayout(user, id).catch(() => null) : null,
  ]);
  if (result.error || !result.data) return <p role="alert">Performance report unavailable. Refresh to retry.</p>;
  const { stats: s, account: a, at, calendar, symbols, sessions, recent } = result.data as Metrics;
  const score = health(a, at);
  const objective = a.start * a.target;
  const link = (m: string) => "?account=" + id + "&month=" + m;
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageTitle
        lead="Trader"
        fade="insights"
        lede="Results for one account since its last reset. Replay examples are excluded."
      >
        <Link href="/dashboard/journal" className={btn.light}>
          Open journal
        </Link>
      </PageTitle>
      <form className="flex flex-wrap gap-3 items-center">
        <select className={field() + " max-w-sm"} name="account" aria-label="Trading account" defaultValue={id}>
          {accounts?.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label} · {phaseLabel(x.phase)} · {x.status.replaceAll("_", " ")} · {x.id.slice(0, 6)}
            </option>
          ))}
        </select>
        <input type="hidden" name="month" value={month} />
        <button className={btn.ink}>View account</button>
        <p className={muted}>As of {new Date(at).toUTCString()}</p>
      </form>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Realized net P&L" value={money(s.net)} highlight />
        <Stat label="Win rate" value={winRate(s)} />
        <Stat label="Profit factor" value={factor(s)} />
        <Stat label="Avg. planned reward / risk" value={s.avg_rr == null ? "—" : s.avg_rr + "×"} />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Panel className="p-5">
          <h2 className={title}>Account health</h2>
          {score.score == null ? <p>Unavailable</p> : (
            <div className="desk-health">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="44" stroke="var(--ws-line)" />
                <circle cx="50" cy="50" r="44" pathLength="100"
                  stroke="var(--ws-1)" strokeLinecap="round" strokeDasharray={score.score + " 100"} />
              </svg>
              <strong>{score.score}<small> / 100</small></strong>
            </div>
          )}
          <p className={muted}>Remaining drawdown room using the tighter limit. A snapshot, not a prediction.</p>
          {score.score != null ? (
            <>
              {[
                ["Daily", score.daily],
                ["Overall", score.overall],
              ].map(([k, v]) => (
                <Progress
                  key={k}
                  value={Number(v)}
                  total={1}
                  label={k + " used · " + (Number(v) * 100).toFixed(1) + "%"}
                />
              ))}
            </>
          ) : (
            <p className="text-sm mt-3">
              Status · {a.status}. Check the terminal for current equity and the daily reset.
            </p>
          )}
          <p className="text-sm mt-2">
            {a.open} open · {a.noStop} without stop loss
          </p>
        </Panel>
        <Panel className="p-5">
          <h2 className={title}>Challenge progress</h2>
          <p className="capitalize">
            {phaseLabel(a.phase)} · {a.status.replaceAll("_", " ")}
          </p>
          {objective > 0 && (
            <Progress
              value={a.equity - a.start}
              total={objective}
              label={money(Math.max(0, a.start + objective - a.equity)) + " remaining to target"}
            />
          )}
          {a.required > 0 && (
            <Progress
              value={a.days}
              total={a.required}
              label={Math.max(0, a.required - a.days) + " trading days remaining"}
            />
          )}
          <p className={muted}>
            Equity {money(a.equity)} · Starting balance {money(a.start)}. Phase decisions come from the risk worker.
          </p>
        </Panel>
        <Panel className="p-5">
          <h2 className={title}>Next payout</h2>
          {payout ? (
            <>
              <p className="font-semibold text-xl">
                {payout.nextEligibleAt ? (
                  <Countdown to={payout.nextEligibleAt} />
                ) : payout.blockers.length ? (
                  "Requirements pending"
                ) : (
                  "Eligible to request"
                )}
              </p>
              <ul className="my-3 text-sm space-y-2">
                {payout.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm mb-3">
              {a.phase === "funded" ? "Check eligibility on the payouts page." : "Available on funded accounts."}
            </p>
          )}
          <Link className="underline text-sm" href="/dashboard/payouts">
            Check payouts
          </Link>
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Panel className="p-4 sm:p-6 min-w-0">
          <div className="flex gap-3 items-center">
            <h2 className="text-lg font-semibold mr-auto">Daily P&L</h2>
            <Link aria-label="Previous month" href={link(adjacent(-1))} prefetch={false}>
              ←
            </Link>
            {month}
            <Link aria-label="Next month" prefetch={false} href={link(adjacent(1))}>
              →
            </Link>
          </div>
          <p className={muted}>
            Trading day closes at 5 pm New York · USD · {money(calendar.reduce((n, x) => n + x.net, 0))} this month
          </p>
          <div className="grid grid-cols-7 mt-4 gap-1 text-xs">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="text-center py-2">
                {d}
              </div>
            ))}
            {Array.from({ length: (first.getUTCDay() + 6) % 7 }, (_, i) => (
              <div key={"pad" + i} />
            ))}
            {Array.from({ length: dayCount }, (_, i) => {
              const x = calendar.find((c) => Number(c.day.slice(-2)) === i + 1);
              return (
                <div
                  key={i}
                  className={
                    "min-w-0 p-1 sm:p-2 rounded-lg min-h-16 " +
                    (!x || x.net === 0 ? "bg-black/5" : x.net > 0 ? "bg-emerald-400/20" : "bg-red-400/20")
                  }
                >
                  <span>{i + 1}</span>
                  {x && (
                    <>
                      <p className="font-semibold break-all text-[10px] sm:text-xs">{money(x.net)}</p>
                      <span className="text-[10px]">{x.trades}×</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
        <Panel className="p-5">
          <h2 className={title}>Automatic trade review</h2>
          <p className="text-sm">{insight(s)}</p>
          <p className="text-sm mt-3">
            {s.wins} wins · {s.losses} losses · {s.closed_count - s.wins - s.losses} flat
          </p>
          <p className={muted}>
            Average net {money(s.expectancy)} · Average hold {s.hold_minutes ?? "—"} min · Avg win / loss{" "}
            {s.payoff ?? "—"} · {s.rr_count} closes with valid stop and target data for planned R/R.
          </p>
          <h3 className="font-semibold mt-5 mb-2">Sessions by net P&L</h3>
          {sessions.map((x, i) => (
            <div key={x.session} className="flex justify-between text-sm py-1">
              <span>
                {x.session} {i === 0 ? "· Best" : ""} · {x.trades}
              </span>
              <b>{money(x.net)}</b>
            </div>
          ))}
          <p className={muted}>
            Entry hour in UTC · Asia 00–07, London 07–13, New York 13–21, Late 21–24. These are fixed time buckets.
          </p>
          <h3 className="font-semibold mt-4">Most traded</h3>
          {symbols.map((x) => (
            <div key={x.symbol} className="flex justify-between text-sm py-1">
              <span>
                {x.symbol} · {x.trades}
              </span>
              <b>{money(x.net)}</b>
            </div>
          ))}
        </Panel>
      </div>
      <Panel className="p-5">
        <h2 className={title}>Latest closes</h2>
        {recent.length === 0 && <p>No closed trades yet.</p>}
        {recent.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 border-t border-black/10 py-3 text-sm">
            <b>
              {r.symbol} · {r.direction}
            </b>
            <span className={muted}>
              {new Date(r.close_time).toUTCString()} · {r.session} · {r.minutes} min · {r.reason}
            </span>
            <b className="ml-auto">{money(r.pnl)}</b>
          </div>
        ))}
      </Panel>
      <Panel className="p-5">
        <h2 className={title}>Milestones & performance profile</h2>
        <div className="flex flex-wrap gap-2">
          {badges(s).map((b) => (
            <span key={b} className="rounded-full bg-emerald-400/20 px-3 py-2 text-sm font-medium">
              {b}
            </span>
          ))}
        </div>
        <p className="my-4 text-sm">
          Only the selected account’s aggregate results and milestones are shared. Your email, account number, open
          positions, trade details and notes stay private.
        </p>
        {sharing.error ? (
          <span>Sharing settings unavailable</span>
        ) : (
          <Share key={id} account={id} initial={sharing.data?.token ?? null} />
        )}
      </Panel>
    </div>
  );
}
