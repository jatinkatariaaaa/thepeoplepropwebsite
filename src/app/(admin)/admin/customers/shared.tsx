import Link from "@/components/IntentLink";
import { base, label } from "./model";

export function Badge({ value }: { value:string }) {
  const color = /^(approved|verified|funded|active|paid|passed|resolved|completed|issued)$/i.test(value)
    ? "bg-emerald-50 text-emerald-800" : /breach|banned|suspended|reject|overdue|urgent|mismatch|revoked/i.test(value)
    ? "bg-red-50 text-red-800" : /pending|due|reply|open|review|progress|follow/i.test(value)
    ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700";
  return <span className={"inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize " + color}>{label(value)}</span>;
}

export function Unavailable() {
  return <div role="alert" className="rounded-3xl bg-white/80 p-8">
    <h1 className="mb-2 font-semibold">Customer data unavailable</h1>
    <p>Refresh to try again, or <Link className="underline" href={base}>open the directory</Link>.</p>
  </div>;
}

export const field = "min-w-0 rounded-2xl border border-black/10 bg-white/90 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-emerald-700";
export const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-[#112a24] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50";
