import { ist, symbols, type Snapshot } from "./model";
import { panel, input, btn, type Submit } from "./shared";
export default function Controls({
  data: { view, windows, at },
  submit,
}: {
  data: Extract<Snapshot, { windows: unknown }>;
  submit: Submit;
}) {
  const pause = view === "emergency";
  return (
    <div className="grid xl:grid-cols-[1fr_1.12fr] gap-4 items-start">
      <section className={panel}>
        <h2 className="font-semibold text-lg">
          {pause ? "Pause an instrument" : "Schedule a maintenance window"}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {pause
            ? "New entries and pending fills stop for this symbol. The pause expires automatically."
            : "Schedule at least 24 hours ahead in IST. A dashboard announcement, banner and popup are scheduled for all traders 24 hours before the start. The window expires automatically after up to 48 hours."}
        </p>
        <form onSubmit={submit} className="space-y-4 text-sm font-semibold mt-5">
          <input type="hidden" name="action" value={pause ? "pause" : "schedule"} />
          {pause ? (
            <>
              <div className="grid sm:grid-cols-2 gap-3">
                <label>
                  Instrument
                  <select className={input} name="symbol" required defaultValue="">
                    <option value="" disabled>
                      Select…
                    </option>
                    {symbols.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Duration
                  <select className={input} name="minutes" defaultValue="15">
                    {[5, 15, 30, 60, 240, 720].map((m) => (
                      <option key={m} value={m}>
                        {m >= 60 ? m / 60 + " hours" : m + " minutes"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                Type the symbol to confirm
                <input className={input} required name="confirm" autoComplete="off" />
              </label>
            </>
          ) : (
            <>
              <label className="block">
                Pause
                <select name="scope" className={input}>
                  <option value="checkout">Checkout only</option>
                  <option value="trading">New trades and pending fills</option>
                  <option value="both">Checkout and new trading</option>
                </select>
              </label>
              <div className="grid sm:grid-cols-2 xl:grid-cols-1 gap-3">
                {["start", "end"].map((k) => (
                  <label key={k} className="min-w-0 capitalize">
                    {k} (IST)
                    <input type="datetime-local" className={input} required name={k} />
                  </label>
                ))}
              </div>
            </>
          )}
          <label className="block">
            Public reason
            <textarea
              className={input}
              minLength={5}
              maxLength={180}
              name="reason"
              placeholder="What traders need to know"
              required
            />
          </label>
          <div className="bg-amber-50 text-amber-950 rounded-xl p-4 text-xs font-normal leading-relaxed">
            Closing positions, SL/TP, risk checks and cancellations stay available. Pending orders stay queued
            and can fill when trading resumes. Login, support and payment callbacks stay online.
          </div>
          <button className={pause ? "rounded-full px-5 py-3 bg-red-800 text-white" : btn}>
            {pause ? "Review pause" : "Review schedule"}
          </button>
        </form>
      </section>
      <section className={panel}>
        <h2 className="font-semibold text-lg">Active and upcoming</h2>
        <p className="mt-2 text-xs text-slate-600">
          All windows · IST · Ending one window keeps other restrictions in place.
        </p>
        {windows.length === 0 && (
          <div className="mt-6 p-5 rounded-xl border border-dashed text-sm">
            No active pauses or scheduled maintenance.
          </div>
        )}
        {windows.map((w) => (
          <form key={w.id} onSubmit={submit} className="border-t border-black/10 mt-5 pt-5">
            <div className="flex justify-between gap-3 items-center">
              <b>
                {w.symbol ??
                  { trading: "New trading", checkout: "Checkout", both: "Checkout and trading" }[w.scope]}
              </b>
              <span className="rounded-full px-3 py-1 bg-amber-100 text-xs font-semibold">
                {Date.parse(w.starts_at) <= Date.parse(at) ? "Active" : "Scheduled"}
              </span>
            </div>
            <p className="text-sm mt-2 break-words">{w.reason}</p>
            <p className="text-xs my-2 text-slate-600">
              {ist(w.starts_at)} – {ist(w.ends_at)}
            </p>
            <input type="hidden" name="action" value="cancel" />
            <input type="hidden" name="id" value={w.id} />
            <button className="text-xs text-red-800 font-bold underline">
              {w.symbol ? "End pause" : "Cancel maintenance"}
            </button>
          </form>
        ))}
      </section>
    </div>
  );
}
