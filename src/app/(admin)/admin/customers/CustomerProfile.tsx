"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { ArrowLeft, ArrowUpRight, RefreshCw, Copy, History, MessageSquare, Wallet, CircleDollarSign, ShieldCheck, NotebookPen, Receipt, Award, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Panel, PanelHead } from "@/components/dashboard/glass";
import { base, date, money, label, needsReply, type ProfileData, type Scope } from "./model";
import { Badge } from "./shared";
import Notes from "./Notes";

const icons = {Profile:UserRound,Accounts:Wallet,Support:MessageSquare,Purchases:Receipt,Payouts:CircleDollarSign,KYC:ShieldCheck,Certificates:Award,Notes:NotebookPen};
type Category = keyof typeof icons;
type Entry = {group:Category; title:string; detail:string; at:string; status?:string; href?:string; mismatch?:boolean};

function history(d:ProfileData,signIn:string|null) {
  const items:Entry[]=[{group:"Profile",title:"Customer registered",detail:"Profile created",at:d.profile.joined}];
  if (signIn) items.push({group:"Profile",title:"Most recent sign-in",detail:"Supabase Auth",at:signIn});
  for (const a of d.accounts ?? []) {
    const difference = !!a.terminal_status && a.terminal_status !== a.crm_status;
    const values = a.terminal_id ? "Balance "+money(a.balance)+" · Equity "+money(a.equity)+" · "+a.positions+" open positions · "+a.working+" pending orders"
      : "Terminal data unavailable";
    const detail = [label(a.program_key),money(a.starting_balance),a.phase_index ? "Phase "+a.phase_index : label(a.phase),
      difference && "Website "+a.crm_status+" · Terminal "+a.terminal_status,values,
      a.updated_at && "Terminal update "+date(a.updated_at,true),a.breach_reason].filter(Boolean).join(" · ");
    items.push({group:"Accounts",title:"Account "+(a.account_number || a.id.slice(0,8)),status:a.crm_status,
      detail,at:a.breached_at || a.passed_at || a.created_at,href:"/admin/trading/accounts/"+a.id,mismatch:difference});
  }
  for (const t of d.tickets ?? []) items.push({group:"Support",title:t.subject || "Support ticket",status:t.status,
    detail:[label(t.priority)+" priority",needsReply(t) && "Awaiting reply","Opened "+date(t.created_at)].filter(Boolean).join(" · "),
    at:t.updated_at,href:"/admin/tickets/"+t.id});
  for (const o of d.orders ?? []) items.push({group:"Purchases",title:money(o.price_amount)+" · "+label(o.program_key)+" "+label(o.kind),
    status:o.payment_status,at:o.paid_at || o.created_at,detail:[money(o.account_size)+" account",o.order_id || o.id,o.invoice_number,
      o.promo_code && "Coupon "+o.promo_code,o.refund_status && o.refund_status!=="none" && "Refund "+label(o.refund_status)+" "+money(o.refund_amount)].filter(Boolean).join(" · ")});
  for (const p of d.payouts ?? []) items.push({group:"Payouts",title:money(p.amount)+" payout",status:p.status,
    at:p.processed_at || p.created_at,detail:"Requested "+date(p.created_at)+" · "+p.id});
  for (const k of d.kyc) items.push({group:"KYC",title:label(k.document_type),status:k.status,
    at:k.reviewed_at || k.created_at,detail:"Submitted "+date(k.created_at,true)});
  for (const c of d.certificates ?? []) items.push({group:"Certificates",title:label(c.kind),status:c.status,
    at:c.issued_at,detail:c.number});
  for (const n of d.notes) items.push({group:"Notes",title:n.author+" · "+label(n.team),at:n.completed_at || n.created_at,
    status:n.completed_at?"Completed":n.due_on?"Follow-up":"Note",detail:[n.body,n.due_on && "Due "+date(n.due_on),
      n.completed_at && "Created "+date(n.created_at,true)+" · Completed by "+(n.closer || "Admin")].filter(Boolean).join("\n")});
  return items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}

export default function CustomerProfile({data:d,role,lastLogin,loginError}:{data:ProfileData;role:Scope;lastLogin:string|null;loginError:boolean}) {
  const u=d.profile;
  const router=useRouter();
  const [busy,start]=useTransition();
  const [tab,setTab]=useState<"Activity"|Category>("Activity");
  const [limit,setLimit]=useState(12);
  const items=history(d,lastLogin);
  const tabs:("Activity"|Category)[]=["Activity",...(d.accounts ? ["Accounts","Support"] as const:[]),
    ...(d.orders?["Purchases","Payouts","Certificates"] as const:[]),"KYC","Notes"];
  const visible=tab==="Activity"?items:items.filter(i=>i.group===tab);
  const replies=d.tickets?.filter(needsReply) ?? [];
  const pending=d.payouts?.filter(p=>p.status==="pending") ?? [];
  const review=d.kyc.filter(k=>k.status==="pending");
  const mismatch=items.filter(i=>i.mismatch);
  const due=d.notes.filter(n=>n.due_on && n.due_on<=d.today && !n.completed_at);
  const stats=[
    ...(d.accounts ? [["Trading accounts",d.accounts.length],["Awaiting reply",replies.length]]:[]),
    ...(d.orders ? [["Paid orders · gross",money(d.paid)],["Paid out",money(d.paid_out)]]:[]),
    ["Open follow-ups",d.notes.filter(n=>n.due_on && !n.completed_at).length],
  ];
  const tools=[
    ["Manage user","/admin/users?search="+u.id],
    ...(d.accounts ? [["Trading accounts","/admin/trading/accounts?search="+encodeURIComponent(u.email || u.id)]]:[]),
    ...(d.kyc.length ? [["Review KYC","/admin/kyc?customer="+u.id]]:[]),
    ...(d.payouts?.length ? [["Review payouts","/admin/payouts?customer="+u.id]]:[]),
  ];
  const switchTab=(next:typeof tab)=>{setTab(next);setLimit(12);};
  return <div className="mx-auto max-w-7xl text-[var(--g-ink)]">
    <div className="mb-5 flex items-center justify-between">
      <Link href={base} className="flex items-center gap-2 text-sm font-semibold"><ArrowLeft size={16}/>Customer 360</Link>
      <button type="button" disabled={busy} onClick={()=>start(()=>router.refresh())} className="flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm font-medium">
        <RefreshCw size={14} className={busy?"animate-spin":""}/> Refresh</button>
    </div>
    <section className="mb-5 rounded-[28px] bg-[#102922] p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><Badge value={u.status}/><Badge value={"KYC · "+(u.kyc || "none")}/></div>
          <h1 className="my-3 break-words text-3xl font-semibold tracking-tight">{u.name || "Unnamed customer"}</h1>
          <div className="flex flex-wrap gap-x-4 gap-y-1 break-all text-sm text-white/85"><span>{u.email}</span><span>{u.phone || "No phone"}</span><span>{u.country}</span></div>
          <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(u.id);toast.success("Customer ID copied");}catch{toast.error("Could not copy ID");}}}
            className="mt-3 inline-flex max-w-full items-center gap-2 break-all text-left font-mono text-xs text-[#cbfb45]" aria-label={"Copy customer ID "+u.id}>
            {u.id}<Copy className="shrink-0" size={13}/></button>
        </div>
        <div className="space-y-1 text-sm text-white/85"><p>Joined · {date(u.joined)}</p><p>Last sign-in · {loginError?"Unavailable":lastLogin?date(lastLogin,true)+" IST":"No sign-in recorded"}</p></div>
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {stats.map(([k,v])=><div key={k} className="min-w-32 flex-1 rounded-2xl bg-white/[.08] px-4 py-3"><p className="text-xs text-white/75">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p></div>)}
      </div>
    </section>
    <nav aria-label="Customer actions" className="mb-5 flex flex-wrap items-center gap-2">
      {tools.map(([name,url])=><Link key={name} href={url} className="flex items-center gap-2 rounded-full bg-white/85 px-4 py-2.5 text-[13px] font-semibold hover:bg-white">{name}<ArrowUpRight size={14}/></Link>)}
      <a href="#case-notes" className="rounded-full bg-[#cbfb45] px-4 py-2.5 text-[13px] font-semibold">Add note or follow-up</a>
    </nav>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_350px]">
      <div className="min-w-0 space-y-5">
        {(replies.length+pending.length+review.length+mismatch.length+due.length)>0 &&
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
            <strong>Needs attention</strong>
            {replies.length>0 && <Link className="underline" href={"/admin/tickets/"+replies[0].id}>{replies.length} awaiting reply</Link>}
            {review.length>0 && <Link className="underline" href={"/admin/kyc?customer="+u.id}>{review.length} KYC pending</Link>}
            {pending.length>0 && <Link className="underline" href={"/admin/payouts?customer="+u.id}>{pending.length} pending payouts</Link>}
            {mismatch.length>0 && <button className="underline" onClick={()=>switchTab("Accounts")}>{mismatch.length} status mismatches</button>}
            {due.length>0 && <a className="underline" href="#case-notes">{due.length} follow-ups due</a>}
          </div>}
        <Panel>
          <PanelHead title="Customer history" icon={History} sub="Latest activity per record · IST"/>
          <div className="flex flex-wrap gap-1.5 p-4">
            {tabs.map(t=><button type="button" key={t} aria-pressed={t===tab} onClick={()=>switchTab(t)} className={"rounded-full px-3 py-2 text-xs font-semibold "+(t===tab?"bg-[#132b24] text-white":"bg-white/80 hover:bg-white")}>
              {t} {t!=="Activity" && items.filter(i=>i.group===t).length}
            </button>)}
          </div>
          <ol className="divide-y divide-black/[.06]">
            {visible.slice(0,limit).map((i,index)=>{
              const Icon=icons[i.group];
              return <li key={index} className="flex gap-3 px-5 py-4 sm:px-6">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-900/[.07] text-emerald-800"><Icon size={17}/></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-500"><span>{i.group}</span><time>{date(i.at,true)}</time></div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {i.href?<Link href={i.href} className="break-words text-emerald-900 hover:underline">{i.title} <ArrowUpRight size={14} className="inline"/></Link>:<span className="break-words">{i.title}</span>}
                    {i.status && <Badge value={i.status}/>}{i.mismatch && <Badge value="Status mismatch"/>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-600">{i.detail}</p>
                </div>
              </li>;
            })}
          </ol>
          {!visible.length && <p className="p-6 text-center text-sm text-slate-600">No records in this section.</p>}
          {visible.length>limit && <button type="button" onClick={()=>setLimit(v=>v+12)} className="w-full p-4 text-sm font-semibold text-emerald-900">Show more · {visible.length-limit} remaining</button>}
        </Panel>
        {d.affiliate && <Panel className="p-6"><h2 className="font-semibold">Affiliate · {d.affiliate.code} <Badge value={d.affiliate.status}/></h2>
          <p className="mt-2 text-sm">{d.affiliate.referrals} referrals · {money(d.affiliate.earnings)} earned · {money(d.affiliate.pending)} pending</p></Panel>}
      </div>
      <Notes data={d} role={role}/>
    </div>
  </div>;
}
