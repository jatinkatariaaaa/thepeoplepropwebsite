"use client";

import { useState, useTransition } from "react";
import Link from "@/components/IntentLink";
import { ArrowUpRight, Search, ArrowLeft, ArrowRight, LoaderCircle, UsersRound } from "lucide-react";
import { Panel, PageTitle } from "@/components/dashboard/glass";
import { base, date, queues, visibleQueues, type Directory, type Queue, type Scope } from "./model";
import { Badge, action, field } from "./shared";
import { searchCustomers } from "./actions";

export default function Customers({ initial, role }: { initial: Directory; role: Scope }) {
  const [view,setView] = useState<{data:Directory; query:string; queue:Queue; page:number} | null>(null);
  const { data, query, queue, page } = view ?? {data:initial,query:"",queue:"all",page:1};
  const [input,setInput] = useState("");
  const [failed,setFailed] = useState(false);
  const [busy,start] = useTransition();
  const load = (q:string, filter:Queue, n=1) => {
    if (busy) return;
    start(async () => {
      try {
        const next = await searchCustomers(q,filter,n);
        if (!next) throw new Error();
        setView({data:next,query:q,queue:filter,page:n});
        setFailed(false);
      } catch { setFailed(true); }
    });
  };
  const reset = () => {setInput(""); load("","all");};
  const help = ["name","email","phone","customer ID",role !== "finance" && "trading account",role !== "support" && "order or invoice"].filter(Boolean).join(", ");
  return (
    <div className="mx-auto max-w-7xl text-[var(--g-ink)]">
      <PageTitle lead="Customer" fade="360" lede="Find a trader, review their history and keep track of the next action.">
        <Link className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ws-accent)]" href="/admin/users">Manage users <ArrowUpRight size={16}/></Link>
      </PageTitle>
      <section className="mb-5 rounded-[20px] bg-[#1e1e1e] p-5 text-white sm:p-7">
        <form onSubmit={e=>{ e.preventDefault();load(input.trim(),"all"); }}>
          <label htmlFor="customer-search" className="mb-3 block font-semibold">Find a customer</label>
          <div className="flex gap-2">
            <input id="customer-search" className={field+" flex-1 !bg-white text-[#13251f]"} type="search" placeholder="Search customers" autoComplete="off"
              maxLength={128} value={input} onChange={e=>setInput(e.target.value)} />
            <button disabled={busy} className={action+" !bg-[#ddf99f] !text-[#14251e]"} aria-label="Search">
              {busy ? <LoaderCircle size={18} className="animate-spin"/> : <Search size={18}/>}<span className="hidden sm:inline">Search</span>
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-white/75">Search by {help}.</p>
        </form>
        <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:flex xl:flex-wrap">
          {visibleQueues(role).map(q=><button key={q} disabled={busy} aria-pressed={queue===q}
            onClick={()=>load(input.trim(),q)} className={"flex flex-col items-start rounded-2xl p-3 text-left xl:flex-1 " +
              (queue===q ? "bg-[#ddf99f] text-[#13251f]" : "bg-white/[.08] hover:bg-white/15")}>
            <span className="text-2xl font-semibold tabular-nums">{data.counts[q].toLocaleString("en-US")}</span>
            <span className="mt-1 text-xs font-medium">{queues[q]}</span>
          </button>)}
        </div>
      </section>
      {failed && <p role="alert" className="mb-4 rounded-2xl bg-red-50 p-4 text-sm text-red-900">Search failed. The previous results are still visible. Try again.</p>}
      <Panel aria-busy={busy} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6">
          <h2 aria-live="polite" className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold"><UsersRound size={18}/>{queues[queue]} · {data.total.toLocaleString("en-US")}
            {query && <span className="max-w-64 truncate text-sm font-normal">matching “{query}”</span>}
          </h2>
          <button type="button" disabled={busy} onClick={reset} className="text-sm font-semibold text-[var(--ws-accent)]">{query || queue!=="all" ? "Clear filters" : "Refresh"}</button>
        </div>
        <div className="hidden grid-cols-[2fr_1fr_1.3fr_1fr_24px] gap-4 border-y border-black/5 bg-black/[.025] px-6 py-3 text-xs font-medium text-[var(--ws-soft)] lg:grid">
          <span>Customer</span><span>Status</span><span>Next action</span><span>Joined</span><span/>
        </div>
        {!data.rows.length && <p className="p-10 text-center text-sm">No customers match these filters.</p>}
        <div className="divide-y divide-black/[.06]">
          {data.rows.map(r=><Link prefetch={false} key={r.id} href={base+"/"+r.id}
            className="grid grid-cols-[1fr_24px] items-center gap-3 px-5 py-4 hover:bg-[var(--admin-subtle)] lg:grid-cols-[2fr_1fr_1.3fr_1fr_24px] lg:gap-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#e1eee9] font-semibold uppercase text-emerald-900">{(r.name || r.email || "?").slice(0,1)}</span>
              <div className="min-w-0"><p className="truncate text-sm font-semibold">{r.name || r.email || "Unnamed customer"}</p>
                {r.name && <p className="truncate text-[13px] text-[var(--ws-soft)]">{r.email}</p>}
                {r.phone_number && <p className="text-xs text-[var(--ws-soft)]">{r.phone_number}</p>}</div>
            </div>
            <div className="col-start-1 flex flex-wrap items-center gap-2 lg:col-auto"><Badge value={r.status}/><span className="text-xs text-[var(--ws-soft)]">KYC · {r.kyc_status || "none"}</span></div>
            <div className="col-start-1 flex flex-wrap items-center gap-1.5 lg:col-auto">
              {r.reply && <Badge value="Reply"/>}{r.review && <Badge value="KYC review"/>}{r.payout && <Badge value="Payout pending"/>}
              {r.next_due && <Badge value={(r.due?"Due · ":"Follow up · ")+date(r.next_due)}/>}
              {!r.reply && !r.review && !r.payout && !r.next_due && <span className="text-xs text-[var(--ws-soft)]">Nothing pending</span>}
            </div>
            <span className="hidden text-[13px] text-[var(--ws-soft)] lg:block">{date(r.created_at)}</span>
            <ArrowUpRight size={17} className="col-start-2 row-start-1 text-[var(--ws-accent)] lg:col-auto lg:row-auto"/>
          </Link>)}
        </div>
        {data.total>25 && <footer className="flex items-center justify-between border-t border-black/5 p-4 text-sm">
          <button className="flex items-center gap-1 p-2 disabled:opacity-40" disabled={busy||page<=1} onClick={()=>load(query,queue,page-1)}><ArrowLeft size={15}/> Previous</button>
          <span>{page} / {Math.ceil(data.total/25)}</span>
          <button className="flex items-center gap-1 p-2 disabled:opacity-40" disabled={busy||page*25>=data.total} onClick={()=>load(query,queue,page+1)}>Next <ArrowRight size={15}/></button>
        </footer>}
      </Panel>
    </div>
  );
}
