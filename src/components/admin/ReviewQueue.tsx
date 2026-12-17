"use client";

import { useState, type ReactNode } from "react";
import { format } from "date-fns";

interface ReviewRow {
  id: string;
  created_at: string;
  status: string;
  profiles: { email: string; display_name: string } | null;
}

export function ReviewQueue<T extends ReviewRow>({ rows, title, action, onReview, summary, details, children }: {
  rows: T[];
  title: string;
  action: string;
  onReview: (record: T) => void;
  summary: (record: T) => string;
  details: (record: T) => [string, string][];
  children: ReactNode;
}) {
  const [full, setFull] = useState(false);
  const [selection, select] = useState("");
  const current = rows.find(row => row.id === selection) ?? rows[0];
  const name = (row: T) => row.profiles?.display_name || row.profiles?.email || "Trader";
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-semibold">{title} · {rows.length}</h2>
        <div className="ops-tabs">
          <button type="button" aria-pressed={!full} onClick={() => setFull(false)}>Review</button>
          <button type="button" aria-pressed={full} onClick={() => setFull(true)}>Full table</button>
        </div>
      </div>
      {full ? children : !current ? <p className="ops-panel text-center">No matching records.</p> :
        <div className="admin-payout-layout review-queue">
          <div className="ops-panel">
            <div className="ops-payout-list" data-lenis-prevent="" key={rows[0]?.id}>
              {rows.map(row => (
                <button key={row.id} type="button" aria-pressed={current.id === row.id} onClick={() => {
                  select(row.id);
                  if (window.matchMedia("(max-width: 759px)").matches) onReview(row);
                }}>
                  <span className="ops-person">
                    <span className="ops-avatar">{name(row)[0].toUpperCase()}</span>
                    <span className="min-w-0">
                      <strong className="block truncate">{name(row)}</strong>
                      <small className="block truncate">{format(new Date(row.created_at), "MMM d, yyyy")} · {row.status.replaceAll("_", " ")}</small>
                    </span>
                  </span>
                  <b>{summary(row)}</b>
                </button>
              ))}
            </div>
          </div>
          <aside className="ops-panel ops-breakdown">
            <div className="break-words">
              <h3 className="text-lg font-semibold">{name(current)}</h3>
              <small>{current.profiles?.email}</small>
            </div>
            <div className="ops-receipt">
              <small className="mb-4 capitalize">{current.status.replaceAll("_", " ")}</small>
              <dl>{details(current).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value || "—"}</dd></div>)}</dl>
            </div>
            <button type="button" className="ops-primary" onClick={() => onReview(current)}>{action} →</button>
          </aside>
        </div>
      }
    </section>
  );
}
