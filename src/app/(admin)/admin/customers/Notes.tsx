"use client";
import { useRef, useTransition } from "react";
import { Check, NotebookPen } from "lucide-react";
import { toast } from "sonner";
import { Panel, PanelHead } from "@/components/dashboard/glass";
import { date, label, type ProfileData, type Scope } from "./model";
import { action, Badge, field } from "./shared";
import { updateCase } from "./actions";

export default function Notes({data,role}:{data:ProfileData;role:Scope}) {
  const [busy,start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const key = useRef("");
  function save(body:FormData) {
    start(async ()=>{
      try {
        const result = await updateCase(data.profile.id,body);
        if (!result.ok) { toast.error(result.message); return; }
        if (body.get("action")==="add") {
          form.current?.reset();
          key.current="";
          toast.success("Team note saved");
        } else toast.success("Follow-up completed");
      } catch {toast.error("Could not confirm the change. Refresh before retrying.");}
    });
  }
  const pending = data.notes.filter(n=>n.due_on && !n.completed_at).sort((a,b)=>a.due_on!.localeCompare(b.due_on!));
  return <Panel id="case-notes" className="min-w-0 self-start">
    <PanelHead title="Internal notes" icon={NotebookPen} sub={role==="super_admin" ? "New notes are visible to Super Admins only." : "Visible to your team and Super Admins."}/>
    <div className="p-5">
      <form ref={form} className="space-y-3" onSubmit={e=>{
        e.preventDefault();
        if (busy) return;
        const payload=new FormData(e.currentTarget);
        key.current ||= crypto.randomUUID();
        payload.set("id",key.current);
        payload.set("action","add");
        save(payload);
      }}>
        <textarea className={field+" block w-full resize-y"} name="body" required disabled={busy} maxLength={2000} rows={4}
          aria-label="Internal note" placeholder="What happened? What should the team do next?" />
        <label className="block text-xs font-medium">Follow-up date (IST, optional)
          <input type="date" name="due" min={data.today} disabled={busy} className={field+" mt-2 block w-full"}/>
        </label>
        <p className="text-xs leading-5 text-slate-500">Scheduled items appear in the follow-up list. No message is sent to the customer. Keep passwords and identity numbers out of notes.</p>
        <button disabled={busy} className={action+" w-full"}>{busy?"Saving…":"Save note"}</button>
      </form>
      {pending.length>0 && <h3 className="mb-2 mt-6 font-semibold">Open follow-ups · {pending.length}</h3>}
      {pending.map(n=><div key={n.id} className="mt-3 space-y-2 rounded-2xl bg-white/75 p-4">
        <Badge value={(n.due_on! < data.today?"Overdue · ":"Due · ")+date(n.due_on)}/>
        <p className="whitespace-pre-wrap break-words text-sm">{n.body}</p>
        <p className="break-all text-xs text-slate-500">{n.author} · {label(n.team)}</p>
        <button type="button" className="flex items-center gap-1 text-sm font-semibold text-emerald-800" disabled={busy}
          onClick={()=>{const payload=new FormData();payload.set("id",n.id);payload.set("action","complete");save(payload);}}><Check size={15}/> Mark done</button>
      </div>)}
    </div>
  </Panel>;
}
