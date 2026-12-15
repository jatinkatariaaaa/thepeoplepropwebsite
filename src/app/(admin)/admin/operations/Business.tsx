import { money, type Snapshot } from "./model";
import { panel, input, btn, Metrics, type Submit } from "./shared";
export default function Business({
  data: d,
  range,
  busy,
  submit,
}: {
  data: Extract<Snapshot, { view: "analytics" }>;
  range: (n: number) => void;
  busy: boolean;
  submit: Submit;
}) {
  const max = Math.max(1, ...d.days.flatMap((x) => [x.income, x.out]));
  const today = d.days.at(-1)?.day;
  return (
    <>
      <div className="flex gap-2 items-center flex-wrap text-xs font-medium">
        {[1, 7, 30, 90].map((n) => (
          <button
            key={n}
            disabled={busy}
            aria-pressed={n === d.days}
            onClick={() => range(n)}
            className={"rounded-xl px-3 py-2 " + (n === d.days ? "bg-[#ceff50]" : "bg-white")}
          >
            {n === 1 ? "Today" : n + " days"}
          </button>
        ))}
        <span className="ml-auto">
          {d.days[0]?.day} – {today} · IST · USD
        </span>
      </div>
      <Metrics
        items={[
          ["Gross revenue", money(d.revenue), d.sales + " paid sales · " + d.buyers + " buyers"],
          ["Estimated profit", money(d.profit), "After payouts and recorded costs"],
          ["Paid payouts", money(d.paid_out), d.payouts + " paid requests"],
          [
            "Signup conversion",
            d.signups ? ((100 * d.converted) / d.signups).toFixed(2) + "%" : "—",
            d.converted + " buyers from " + d.signups + " new signups",
          ],
        ]}
      />
      <div className="grid lg:grid-cols-[1.65fr_1fr] gap-4">
        <section className={panel}>
          <div className="flex justify-between items-baseline flex-wrap gap-2">
            <h2 className="font-semibold">Daily cash flow</h2>
            <div className="text-xs">
              <span className="text-emerald-800">● Revenue</span>　
              <span className="text-orange-800">● Paid out</span>
            </div>
          </div>
          <div className="text-xs text-slate-500 mt-5">{money(max)}</div>
          <div className="h-44 flex items-end gap-px border-b border-black/20 bg-[repeating-linear-gradient(to_top,transparent,transparent_43px,#102f2610_43px,#102f2610_44px)]">
            {d.days.map((day) => (
              <div
                key={day.day}
                title={day.day + " · Revenue " + money(day.income) + " · Paid out " + money(day.out)}
                className="h-full flex flex-1 items-end justify-center hover:bg-black/5"
              >
                <div
                  className="bg-emerald-800 w-1/2 max-w-12 rounded-t"
                  style={{ height: (100 * day.income) / max + "%" }}
                />
                <div
                  className="bg-orange-400 w-1/2 max-w-12 rounded-t"
                  style={{ height: (100 * day.out) / max + "%" }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-xs mt-2">
            <span>{d.days[0]?.day}</span>
            <span>{today}</span>
          </div>
          <details className="mt-4 text-xs">
            <summary className="cursor-pointer">Daily amounts</summary>
            <div className="max-h-48 overflow-auto">
              {d.days.map((x) => (
                <div key={x.day} className="flex justify-between py-1">
                  <span>{x.day}</span>
                  <span>
                    {money(x.income)} in · {money(x.out)} out
                  </span>
                </div>
              ))}
            </div>
          </details>
        </section>
        <section className={panel}>
          <h2 className="font-semibold mb-3">Profit breakdown</h2>
          {Object.entries({
            "Gross revenue": d.revenue,
            "Payouts incl. fee refunds": -d.paid_out,
            "Other refunds": -d.refunds,
            "Affiliate commissions": -d.commissions,
            "Operating costs": -d.expenses,
            "Estimated profit": d.profit,
          }).map(([k, v]) => (
            <div
              key={k}
              className="flex justify-between gap-2 text-sm py-2 border-b border-black/5 last:font-bold"
            >
              <span>{k}</span>
              <span className="tabular-nums">{money(v || 0)}</span>
            </div>
          ))}
        </section>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <section className={panel}>
          <h2 className="font-semibold">Paid sales by program</h2>
          {d.programs.length === 0 && <p className="my-4 text-sm">No paid sales in this period.</p>}
          {d.programs.map((x) => (
            <div className="mt-4 text-sm" key={x.program}>
              <div className="flex justify-between">
                <span>
                  {x.program} · {x.sales}
                </span>
                <b>{money(x.revenue)}</b>
              </div>
              <div
                className="h-1.5 mt-1 rounded-full bg-emerald-800"
                style={{ width: (100 * x.revenue) / d.revenue + "%" }}
              />
            </div>
          ))}
          <p className="text-xs text-slate-600 mt-5 leading-relaxed">
            {d.free} free orders excluded. Only positive paid orders count as sales. Conversion counts users
            who signed up and purchased during this period. Commissions and standalone refunds follow the sale
            date. Payouts use the date paid. Profit depends on recorded costs and excludes unentered fees and
            taxes.
          </p>
        </section>
        <section className={panel}>
          <h2 className="font-semibold">Operating costs</h2>
          <p className="text-xs mt-1">
            For reporting only. Enter external costs once, excluding payouts and commissions.
          </p>
          <form className="grid sm:grid-cols-2 gap-3 my-4 text-xs font-semibold" onSubmit={submit}>
            <input name="action" type="hidden" value="record_cost" />
            <label>
              Date in IST
              <input
                className={input}
                name="date"
                type="date"
                required
                max={today}
                min={d.days[0].day}
                defaultValue={today}
              />
            </label>
            <label>
              Amount in USD
              <input className={input} name="amount" type="number" step=".01" min=".01" required />
            </label>
            <label className="sm:col-span-2">
              Expense
              <input
                className={input}
                name="reason"
                minLength={3}
                maxLength={100}
                required
                placeholder="Hosting, processing fees…"
              />
            </label>
            <div>
              <button className={btn}>Record cost</button>
            </div>
          </form>
          <div className="max-h-52 overflow-auto">
            {d.costs.map((c) => (
              <form
                key={c.id}
                onSubmit={submit}
                className="flex items-center justify-between gap-2 border-t py-2 text-xs"
              >
                <input type="hidden" name="action" value="void_cost" />
                <input type="hidden" name="id" value={c.id} />
                <span className="break-all">
                  {c.incurred_on} · {c.reason}
                </span>
                <b>{money(c.amount)}</b>
                <button className="text-red-800">Void</button>
              </form>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
