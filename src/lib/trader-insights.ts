export type Stats = {
  closed_count: number;
  wins: number;
  losses: number;
  net: number;
  expectancy: number | null;
  profit_factor: number | null;
  avg_rr: number | null;
  rr_count: number;
  payoff: number | null;
  hold_minutes: number | null;
  active_days: number;
};
export type Mark = {
  start: number;
  equity: number;
  daily: number;
  maxDaily: number;
  maxLoss: number;
  target: number;
  required: number;
  days: number;
  phase: string;
  status: string;
  resetDue: boolean;
  open: number;
  noStop: number;
  updated: string;
};
type Result = { trades: number; net: number };
export type Metrics = {
  at: string;
  account: Mark;
  stats: Stats;
  sessions: (Result & { session: string })[];
  symbols: (Result & { symbol: string })[];
  calendar: (Result & { day: string })[];
  recent: {
    symbol: string;
    direction: string;
    pnl: number;
    session: string;
    reason: string;
    minutes: number;
    close_time: string;
  }[];
};
export const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export const money = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const winRate = (s: Stats) => (s.closed_count ? ((100 * s.wins) / s.closed_count).toFixed(1) + "%" : "—");
export const factor = (s: Stats) =>
  s.profit_factor != null ? s.profit_factor.toFixed(2) : s.wins ? "No losses" : "—";
export function badges(s: Stats) {
  return [
    s.closed_count >= 1 && "First close",
    s.active_days >= 5 && "Five trading days",
    s.closed_count >= 25 && "25 closes",
    s.wins >= 10 && "10 wins",
    s.closed_count >= 20 && s.net > 0 && "Positive after 20+ closes",
  ].filter((v): v is string => !!v);
}
export function health(a: Mark, at: string) {
  const used = (balance: number, limit: number) =>
    balance > 0 && limit > 0 ? Math.max(0, (balance - a.equity) / (balance * limit)) : NaN;
  const daily = used(a.daily, a.maxDaily),
    overall = used(a.start, a.maxLoss);
  const usage = Math.max(daily, overall);
  const valid =
    ["active", "funded"].includes(a.status) &&
    Number.isFinite(usage) &&
    !a.resetDue &&
    a.equity != null &&
    (!a.open || Date.parse(at) - Date.parse(a.updated) < 60000);
  const score = valid ? Math.max(0, Math.round(100 * (1 - usage))) : null;
  return { score, daily, overall };
}
export function insight(s: Stats) {
  if (!s.closed_count) return "Close a trade to start your review.";
  if (s.closed_count < 5) return "Early sample. Review each entry and exit before comparing sessions.";
  if (s.payoff != null && s.payoff < 1)
    return "Your average losing trade is larger than your average winner. Compare stop placement and holding time in the journal.";
  if (s.expectancy != null && s.expectancy < 0)
    return "Average net P&L per close is negative. Review your largest losses and recurring setups.";
  return "Compare your most traded instruments with your strongest session. Check how often you followed your plan.";
}
