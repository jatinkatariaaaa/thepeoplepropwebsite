export const views = {
  analytics: "Live Business Analytics",
  traders: "Live Traders Monitor",
  maintenance: "Maintenance Mode",
  emergency: "Emergency Controls",
};
export type View = keyof typeof views;
export type WindowRow = {
  id: string;
  scope: string;
  symbol: string | null;
  reason: string;
  starts_at: string;
  ends_at: string;
  cancelled_at: string | null;
};
export type Position = {
  symbol: string;
  side: string;
  lots: number;
  price: number;
  sl: number | null;
  tp: number | null;
  quote: string | null;
};
export type Trader = {
  id: string;
  user_id: string;
  name: string;
  email: string;
  account: string;
  phase: string;
  status: string;
  updated_at: string;
  seen_at: string | null;
  floating: number;
  positions: Position[];
  orders: (Pick<Position, "symbol" | "side" | "lots" | "price"> & { kind: string })[];
};
export type Business = {
  at: string;
  revenue: number;
  profit: number;
  paid_out: number;
  payouts: number;
  expenses: number;
  commissions: number;
  refunds: number;
  sales: number;
  buyers: number;
  free: number;
  converted: number;
  signups: number;
  costs: { id: string; reason: string; incurred_on: string; amount: number }[];
  programs: { program: string; revenue: number; sales: number }[];
  days: { day: string; income: number; out: number }[];
};
export type Snapshot =
  | ({ view: "analytics"; days: number } & Business)
  | { view: "traders"; at: string; rows: Trader[] }
  | { view: "maintenance" | "emergency"; at: string; windows: WindowRow[] };
export const symbols =
  "XAUUSD BTC/USD ETH/USD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURGBP EURJPY GBPJPY EURCHF AUDJPY CHFJPY EURAUD GBPAUD USDSGD USDMXN USDZAR".split(
    " ",
  );
export const money = (n: number) =>
  n == null
    ? "Unavailable"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
export const ist = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
