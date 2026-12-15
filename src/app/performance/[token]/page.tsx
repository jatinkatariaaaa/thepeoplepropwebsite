import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase";
import { badges, winRate, factor, money, validId, type Metrics } from "@/lib/trader-insights";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Trader performance · The People Prop",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function Performance({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!validId(token)) notFound();
  const { data: link } = await supabaseAdmin
    .from("performance_links")
    .select("user_id,account_id")
    .eq("token", token)
    .maybeSingle();
  if (!link) notFound();
  const { data } = await supabaseAdmin.rpc("trader_metrics", {
    p_user: link.user_id,
    p_account: link.account_id,
    p_month: new Date().toISOString().slice(0, 7) + "-01",
  });
  if (!data) notFound();
  const { stats: s, account: a, at } = data as Metrics;
  return (
    <main className="min-h-screen bg-[#071712] text-white px-5 py-16">
      <article className="max-w-2xl mx-auto rounded-[32px] border border-white/15 p-7 sm:p-12 bg-gradient-to-br from-[#153f31] to-[#091d16]">
        <p className="uppercase tracking-[.16em] text-xs text-[#ceff50]">
          The People Prop · Verified platform records
        </p>
        <h1 className="mt-6 text-3xl font-semibold">Trader {token.slice(0, 8).toUpperCase()}</h1>
        <p className="capitalize mt-1 text-white/75">
          {a.phase} · {a.status}
        </p>
        <div className="my-9 grid grid-cols-2 gap-6">
          {Object.entries({
            "Net P&L": money(s.net),
            "Win rate": winRate(s),
            "Closed trades": s.closed_count,
            "Profit factor": factor(s),
          }).map(([k, v]) => (
            <div key={k}>
              <p className="text-sm text-white/70">{k}</p>
              <p className="text-2xl sm:text-3xl font-semibold break-words">{v}</p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {badges(s).map((b) => (
            <span key={b} className="rounded-full bg-[#ceff50] text-black px-3 py-1 text-xs font-medium">
              {b}
            </span>
          ))}
        </div>
        <p className="mt-8 text-sm text-white/70">
          One simulated trading account since its latest reset or inception. Closed trades only. Replay examples are
          excluded. Results do not represent cash payouts.
        </p>
        <time className="text-xs text-white/60">{new Date(at).toUTCString()}</time>
      </article>
    </main>
  );
}
