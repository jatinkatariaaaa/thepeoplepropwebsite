"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { RefreshCw, Radio, History, HeartPulse, ContactRound } from "lucide-react";
import { toast } from "sonner";
import { readOperations, changeOperations } from "./actions";
import { views, ist, type Snapshot } from "./model";
import Business from "./Business";
import Traders from "./Traders";
import Controls from "./Controls";
export default function Console({ initial }: { initial: Snapshot }) {
  const [data, setData] = useState(initial),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false),
    writing = useRef(false),
    version = useRef(0);
  const days = data.view === "analytics" ? data.days : 30;
  const refresh = useCallback(
    async (range = days, force = false) => {
      if (!force && (inFlight.current || writing.current)) return;
      const n = ++version.current;
      inFlight.current = true;
      setBusy(true);
      try {
        const next = await readOperations(initial.view, range);
        if (n !== version.current) return;
        if (!next) {
          setFailed(true);
          return;
        }
        setData(next);
        setFailed(false);
      } catch {
        if (n === version.current) setFailed(true);
      } finally {
        if (n === version.current) {
          setBusy(false);
          inFlight.current = false;
        }
      }
    },
    [initial.view, days],
  );
  const interval = data.view === "traders" ? 10 : data.view === "analytics" ? 60 : 30;
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) void refresh();
    };
    const id = setInterval(tick, interval * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, interval]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (writing.current || failed) return;
    const form = e.currentTarget,
      body = new FormData(form),
      action = body.get("action");
    const message =
      action === "pause"
        ? "Pause new entries and pending fills for " +
          body.get("symbol") +
          " for " +
          body.get("minutes") +
          " minutes?"
        : action === "schedule"
          ? "Schedule " +
            body.get("scope") +
            " maintenance from " +
            body.get("start") +
            " to " +
            body.get("end") +
            " IST and notify all dashboard users?"
          : action === "cancel"
            ? "End this window now? Any pending orders may fill on the next eligible tick."
            : action === "void_cost"
              ? "Remove this expense from the profit estimate?"
              : "Record this expense of $" + body.get("amount") + "?";
    if (!window.confirm(message)) return;
    if (!body.has("id")) {
      form.dataset.requestId ??= crypto.randomUUID();
      body.set("id", form.dataset.requestId);
    }
    writing.current = true;
    setSaving(true);
    try {
      const error = await changeOperations(body);
      if (error) toast.error(error);
      else {
        form.reset();
        delete form.dataset.requestId;
        toast.success("Change saved in Activity History.");
      }
    } catch {
      toast.error("Could not confirm the change. Check Activity History.");
    } finally {
      await refresh(days, true);
      writing.current = false;
      setSaving(false);
    }
  }
  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10 text-[var(--ink-950)]">
      <header className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold tracking-[.16em] text-emerald-900 uppercase">
            <Radio size={16} /> Operations
          </div>
          <h1 className="text-3xl font-semibold tracking-tight mt-1">{views[data.view]}</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-right text-slate-600">
            Updated {ist(data.at)} IST
            <br />
            Refreshes every {interval}s
          </span>
          <button
            aria-label="Refresh"
            disabled={busy || saving}
            onClick={() => refresh()}
            className="p-3 rounded-full bg-white border border-black/10"
          >
            <RefreshCw size={17} className={busy ? "animate-spin" : ""} />
          </button>
        </div>
      </header>
      <nav className="flex gap-1.5 flex-wrap text-xs font-semibold">
        {(Object.keys(views) as (keyof typeof views)[]).map((key, i) => (
          <Link
            key={key}
            prefetch={false}
            href={"/admin/" + key}
            aria-current={key === data.view ? "page" : undefined}
            className={
              "px-4 py-2 rounded-full " +
              (key === data.view ? "bg-[#112e25] text-white" : "bg-white/70 hover:bg-white")
            }
          >
            {["Business", "Traders", "Maintenance", "Emergency"][i]}
          </Link>
        ))}
        <Link prefetch={false} className="flex gap-1.5 items-center px-3" href="/admin/infrastructure-health">
          <HeartPulse size={15} />
          Health
        </Link>
        <Link prefetch={false} className="flex gap-1.5 items-center px-3" href="/admin/customers">
          <ContactRound size={15} />
          Customer 360
        </Link>
        <Link prefetch={false} className="flex gap-1.5 items-center px-3" href="/admin/audit">
          <History size={15} />
          Activity
        </Link>
      </nav>
      {failed ? (
        <div role="alert" className="rounded-2xl p-5 bg-amber-50 text-amber-900">
          Refresh failed. Data and controls are hidden until access and connectivity are confirmed.
        </div>
      ) : (
        <fieldset disabled={saving} className="min-w-0 space-y-4 disabled:opacity-70">
          {data.view === "analytics" ? (
            <Business data={data} submit={submit} range={(n) => refresh(n, true)} busy={busy} />
          ) : data.view === "traders" ? (
            <Traders data={data} />
          ) : (
            <Controls data={data} submit={submit} />
          )}
        </fieldset>
      )}
    </div>
  );
}
