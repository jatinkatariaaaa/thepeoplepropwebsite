"use client";

import { useEffect, useState, useMemo } from "react";
import {
  Users,
  DollarSign,
  Ticket,
  ArrowUpRight,
  CreditCard,
  Layers3,
  Wallet,
  MessageSquare,
  ShieldCheck,
  ChevronRight,
  Activity,
} from "lucide-react";
import Link from "@/components/IntentLink";
import dynamic from "next/dynamic";
import { format, subDays } from "date-fns";

const AdminAreaChart = dynamic(
  () =>
    import("@/components/admin/AdminChart").then(
      (module) => module.AdminAreaChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Loading revenue chart"
        className="h-[240px] rounded-xl bg-[var(--paper-2)]"
      />
    ),
  },
);

/* ─── Types ─── */
interface DashboardStats {
  totalUsers: number;
  activeChallenges: number;
  totalRevenue: number;
  pendingPayouts: number;
  openTickets: number;
  activeCoupons: number;
  newUsersToday: number;
  revenueToday: number;
}

interface RecentOrder {
  id: string;
  email: string;
  program_key: string;
  account_size: number;
  price_amount: number;
  payment_status: string;
  created_at: string;
}

interface RecentUser {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

interface ChartPoint {
  date: string;
  revenue: number;
  orders: number;
}

type Range = 7 | 14 | 30;

export default function AdminDashboardClient() {
  const [chart, setChart] = useState<"revenue" | "orders">("revenue");
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [recentUsers, setRecentUsers] = useState<RecentUser[]>([]);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [range, setRange] = useState<Range>(30);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchDashboard() {
      try {
        const response = await fetch("/api/admin/dashboard");
        if (!response.ok) {
          throw new Error("Failed to fetch dashboard data");
        }
        const data = await response.json();

        setStats(data.stats);
        setRecentOrders(data.recentOrders);
        setRecentUsers(data.recentUsers);

        // Build 30-day chart data
        const days: ChartPoint[] = [];
        for (let i = 29; i >= 0; i--) {
          const day = subDays(new Date(), i);
          const dayStr = format(day, "yyyy-MM-dd");
          const dayLabel = format(day, "MMM dd");
          const dayOrders = data.last30DaysPurchases?.filter(
            (p: any) => format(new Date(p.created_at), "yyyy-MM-dd") === dayStr,
          );
          days.push({
            date: dayLabel,
            revenue:
              dayOrders?.reduce(
                (s: number, p: any) => s + Number(p.price_amount),
                0,
              ) || 0,
            orders: dayOrders?.length || 0,
          });
        }
        setChartData(days);
      } catch (err) {
        console.error("Dashboard fetch error:", err);
      } finally {
        setLoading(false);
      }
    }

    fetchDashboard();
  }, []);

  const visibleChart = useMemo(
    () => chartData.slice(-range),
    [chartData, range],
  );

  const rangeRevenue = useMemo(
    () => visibleChart.reduce((s, d) => s + d.revenue, 0),
    [visibleChart],
  );
  const rangeOrders = useMemo(
    () => visibleChart.reduce((s, d) => s + d.orders, 0),
    [visibleChart],
  );

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--ink-200)] border-t-[var(--ink-950)]" />
      </div>
    );
  }

  if (!stats)
    return (
      <div className="ws-box ws-empty" role="alert">
        Could not load the overview.{" "}
        <button className="underline" onClick={() => location.reload()}>
          Retry
        </button>
      </div>
    );
  const usd = (n: number) =>
    n.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    });
  const cards = [
    {
      label: "Total revenue",
      value: usd(stats.totalRevenue),
      detail: usd(stats.revenueToday) + " today",
      icon: DollarSign,
      href: "/admin/reports",
    },
    {
      label: "Total users",
      value: stats.totalUsers.toLocaleString(),
      detail: "+" + stats.newUsersToday + " today",
      icon: Users,
      href: "/admin/users",
    },
    {
      label: "Challenges",
      value: stats.activeChallenges.toLocaleString(),
      detail: "Active and passed",
      icon: Layers3,
      href: "/admin/trading/accounts",
    },
    {
      label: "Paid orders",
      value: rangeOrders.toLocaleString(),
      detail: "Last " + visibleChart.length + " days",
      icon: CreditCard,
      href: "/admin/purchases",
    },
  ];
  const tasks = [
    {
      label: "Pending payouts",
      count: stats.pendingPayouts,
      icon: Wallet,
      href: "/admin/payouts",
    },
    {
      label: "Open tickets",
      count: stats.openTickets,
      icon: MessageSquare,
      href: "/admin/tickets",
    },
    { label: "KYC review", icon: ShieldCheck, href: "/admin/kyc" },
    {
      label: "Active coupons",
      count: stats.activeCoupons,
      icon: Ticket,
      href: "/admin/coupons",
    },
    { label: "Infrastructure health", icon: Activity, href: "/admin/infrastructure-health" },
  ];
  return (
    <div className="ws-home admin-overview mx-auto">
      <div className="ws-title">
        <h1>Business overview</h1>
        <div className="ws-tabs">
          {([7, 14, 30] as const).map((k) => (
            <button
              key={k}
              aria-pressed={range === k}
              onClick={() => setRange(k)}
            >
              {k} days
            </button>
          ))}
        </div>
      </div>
      <div className="ws-split">
        <section className="ws-box ws-chart">
          <div className="ws-rowhead">
            <h3>{chart === "revenue" ? "Revenue" : "Paid orders"}</h3>
            <div className="ws-tabs">
              {(["revenue", "orders"] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={chart === k}
                  onClick={() => setChart(k)}
                >
                  {k === "revenue" ? "Revenue" : "Orders"}
                </button>
              ))}
            </div>
          </div>
          <div className="ws-chartvalue">
            <strong>
              {chart === "revenue"
                ? usd(rangeRevenue)
                : rangeOrders.toLocaleString()}
            </strong>
            <small>
              {visibleChart[0]?.date} – {visibleChart.at(-1)?.date}
            </small>
          </div>
          <AdminAreaChart
            data={visibleChart}
            dataKey={chart}
            height={218}
            color="#d9f99a"
          />
        </section>
        <section className="ws-box ws-tasks">
          <h3>Needs attention</h3>
          {tasks.map(({ label, icon: Icon, count, href }) => (
            <Link key={label} href={href}>
              <Icon size={17} />
              {label}
              <span>{count?.toLocaleString()}</span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </section>
      </div>
      <section className="ws-kpis">
        {cards.map(({ label, value, detail, icon: Icon, href }) => (
          <div className="ws-box" key={label}>
            <div className="admin-kpi-head">
              <span className="flex items-center gap-2"><Icon size={17} />{label}</span>
              <Link href={href} aria-label={label + " details"}><ArrowUpRight size={15} /></Link>
            </div>
            <strong>{value}</strong>
            <small>{detail}</small>
          </div>
        ))}
      </section>
      <div className="ws-split">
        <section className="ws-box ws-list">
          <div className="ws-rowhead">
            <h3>Recent orders</h3>
            <Link className="ws-link" href="/admin/purchases">
              All purchases <ArrowUpRight size={15} />
            </Link>
          </div>
          {recentOrders.length === 0 && (
            <p className="ws-empty">No recent purchases.</p>
          )}
          {recentOrders.map((o) => (
            <div className="ws-order" key={o.id}>
              <div>
                <b>{o.email}</b>
                <small>
                  {o.program_key} · {usd(Number(o.account_size))}
                </small>
              </div>
              <span>{format(new Date(o.created_at), "MMM d, HH:mm")}</span>
              <span className="ws-badge" data-status={o.payment_status}>
                {o.payment_status}
              </span>
              <b>{usd(Number(o.price_amount))}</b>
            </div>
          ))}
        </section>
        <section className="ws-box ws-list">
          <div className="ws-rowhead">
            <h3>New users</h3>
            <Link className="ws-link" href="/admin/users">
              All users <ArrowUpRight size={15} />
            </Link>
          </div>
          {recentUsers.length === 0 && (
            <p className="ws-empty">No new registrations.</p>
          )}
          {recentUsers.slice(0, 4).map((u) => (
            <div className="ws-person" key={u.id}>
              <span>{(u.display_name || u.email || "U")[0].toUpperCase()}</span>
              <div>
                <b>{u.display_name || u.email}</b>
                <small>{u.email}</small>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
