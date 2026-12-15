"use client";
import { useState } from "react";
import { ArrowUpRight, BookOpen, CheckCircle2, Printer, Search } from "lucide-react";

type Page = {name:string; path:string; url?:string; note?:string; actionLabel?:string};
type Section = {name:string; flow:string; topics:{ title:string; first:string; second:string; check:string; pages:Page[] }[]};
const num=(n:number)=>String(n+1).padStart(2,"0");
export default function Handbook({sections}:{sections:Section[]}) {
  const [active,select]=useState(0);
  const [query,setQuery]=useState("");
  const words=query.trim().toLowerCase().split(/\s+/);
  const searching=!!query.trim();
  const all=sections.flatMap(s=>s.topics);
  const results=sections.map(s=>s.topics.filter(t=>{
    const text=[s.name,s.flow,t.title,t.first,t.second,t.check,...t.pages.flatMap(p=>[p.name,p.path])].join(" ").toLowerCase();
    return words.every(w=>text.includes(w));
  }));
  return <div id="manual" className="mx-auto max-w-6xl text-[#152f2a]">
    <style>{`@media print {
      @page {margin:15mm}
      body *:has(#manual) {display:block!important; padding:0!important; overflow:visible!important; min-height:0!important; background:white!important}
      body *:has(#manual)>*:not(:has(#manual)):not(#manual),body>*:not(:has(#manual)),#manual .screen-only {display:none!important}
      #manual .chapter {display:block!important;break-before:page}
      #manual article {display:block!important;break-inside:avoid;border:0;padding:8pt 0}
      #manual * {color:black!important;background:none!important;box-shadow:none!important}
      #manual p {font-size:10pt; line-height:1.45}
    }`}</style>
    <div className="rounded-[26px] bg-[#10392f] p-6 text-white sm:p-9">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#ceff50]"><BookOpen size={18}/> The People Prop / Operations</div>
        <button type="button" onClick={()=>window.print()} className="screen-only inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20"><Printer size={16}/> Print full guide</button>
      </div>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl">Master Guide</h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-white/85">Follow a trader from the first visit to payout. Each workflow includes the screens involved, the steps to follow and a final check.</p>
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#ceff50]"><span>{sections.length} chapters</span><span>{all.length} workflows</span><span>December 2026 edition</span></div>
      <ol className="hidden print:block">{sections.map((s,i)=><li key={s.name} className="mt-4">{num(i)} / {s.name} · {s.flow}</li>)}</ol>
    </div>
    <div className="screen-only my-5 flex items-center gap-3 rounded-2xl border border-black/10 bg-white/85 px-4 py-3">
      <Search size={18}/><input aria-label="Search guide" placeholder="Search workflows, pages or tools" className="min-w-0 flex-1 bg-transparent text-base" value={query} onChange={e=>setQuery(e.target.value)}/>
      {searching&&<button onClick={()=>setQuery("")} className="text-sm underline">Clear</button>}
    </div>
    <div className="grid items-start gap-5 xl:grid-cols-[245px_minmax(0,1fr)] print:block">
      <nav aria-label="Guide chapters" className="screen-only grid gap-1 rounded-2xl bg-white/55 p-2 sm:grid-cols-2 xl:sticky xl:top-24 xl:grid-cols-1">
        {sections.map((s,i)=><button key={s.name} aria-pressed={!searching&&active===i} onClick={()=>{select(i);setQuery("");document.getElementById("guide-content")?.scrollIntoView({block:"start"})}} className="flex items-center gap-2 rounded-xl px-3 py-3 text-left text-sm font-medium hover:bg-white aria-pressed:bg-[#ceff50]">
          <span className="font-mono text-xs opacity-65">{num(i)}</span>{s.name}{searching&&<span className="ml-auto">{results[i].length}</span>}
        </button>)}
      </nav>
      <div id="guide-content" className="min-w-0 scroll-mt-24">
        {searching&&<p role="status" className="screen-only mb-3 text-sm">{results.flat().length || "No"} matching workflows. Clear search to browse by chapter.</p>}
        {sections.map((s,i)=><section key={s.name} className={"chapter mb-7 "+((searching?results[i].length>0:active===i)?"":"hidden")}>
          <h2 className="text-2xl font-semibold tracking-tight">{s.name}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium">{s.flow.split(" → ").map((step,k)=><span key={step} className="flex items-center gap-2">{k>0&&"→"}<span className="rounded-full border border-emerald-900/15 bg-white/65 px-3 py-1.5">{step}</span></span>)}</div>
          {s.topics.map((t,j)=><article key={t.title} className={"mt-4 rounded-[22px] border border-black/5 bg-white/85 p-5 sm:p-6 "+(results[i].includes(t)?"":"hidden")}>
            <h3 className="flex items-baseline gap-3 text-lg font-semibold"><span className="font-mono text-xs text-emerald-700">{num(i)}.{num(j)}</span>{t.title}</h3>
            {[t.first,t.second].map((line,k)=><p key={k} className="mt-3 flex gap-3 text-[14px] leading-6 text-[#39534c]"><span className="font-semibold text-emerald-700">{k+1}.</span>{line}</p>)}
            <p className="mt-4 flex gap-2 rounded-xl bg-[#ecf6ed] p-3 text-[13px] leading-5"><CheckCircle2 size={16} className="mt-0.5 shrink-0"/>{t.check}</p>
            <div className="mt-3 flex flex-wrap gap-2">{t.pages.map(p=>p.url?<a key={p.path} href={p.url} target="_blank" rel="noopener noreferrer" title={[p.actionLabel,p.note,p.path].filter(Boolean).join(" · ")} className="inline-flex items-center gap-1 rounded-lg border border-black/10 px-2.5 py-1.5 text-xs font-medium hover:bg-[#ceff50]">{p.name}<ArrowUpRight size={13} className="screen-only"/></a>:<span key={p.path} className="rounded-lg bg-black/5 px-2.5 py-1.5 text-xs">{p.name}</span>)}</div>
          </article>)}
        </section>)}
        {!searching&&<button className="screen-only rounded-full bg-[#10392f] px-5 py-3 text-sm font-medium text-white" onClick={()=>{select((active+1)%sections.length);document.getElementById("guide-content")?.scrollIntoView()}}>{active===sections.length-1?"Back to start":"Next · "+sections[active+1].name} →</button>}
      </div>
    </div>
  </div>;
}
