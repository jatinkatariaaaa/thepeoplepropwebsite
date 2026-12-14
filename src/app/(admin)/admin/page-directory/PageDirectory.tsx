"use client";

import { useState } from "react";
import { ArrowUpRight, Code2, Search } from "lucide-react";
import { Empty, PageTitle, Panel, PanelHead, btn, field, segment } from "@/components/dashboard/glass";
import type { DirectoryEntry } from "@/lib/page-directory";
import { cn } from "@/lib/utils";

const areas = ["Website", "Dashboard", "Account access", "Admin"] as const;
const sourceBase = "https://github.com/jatinkatariaaaa/thepeoplepropwebsite/blob/main/";
const textLink = "inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium hover:underline focus-visible:outline-2";

function DirectoryRow({ entry }: { entry: DirectoryEntry }) {
  const [identifier, setIdentifier] = useState("");
  const parameter = entry.path.match(/\/\[(id|pageKey)\]$/)?.[1];
  const value = identifier.trim();
  const recordHref = parameter && /^[a-z\d_-]{1,160}$/i.test(value)
    ? entry.path.replace(`[${parameter}]`, encodeURIComponent(value))
    : undefined;
  const openHref = entry.href ?? (entry.path.includes("[") ? undefined : entry.path);
  const sourceHref = sourceBase + entry.source.split("/").map(encodeURIComponent).join("/");

  return (
    <li className="px-5 py-3 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <div className="min-w-0 flex-1 basis-52">
          <h3 className="text-[15px] font-semibold text-[var(--g-ink)]">{entry.name}</h3>
          <code className="block break-all text-xs text-[var(--g-muted-ink)]">{entry.path}</code>
          {entry.note && <p className="mt-1 text-xs leading-relaxed text-[var(--g-muted-ink)]">{entry.note}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={sourceHref} target="_blank" rel="noopener noreferrer" className={cn(textLink, "text-[var(--g-muted-ink)]")}
            aria-label={`View source for ${entry.name} on GitHub (opens in a new tab)`} title={entry.source}>
            <Code2 aria-hidden="true" className="size-4" /> Source
          </a>
          {openHref && <a href={openHref} target="_blank" rel="noopener noreferrer" className={cn(textLink, "text-[var(--g-emerald)]")}
            aria-label={`${entry.actionLabel || "Open page"} for ${entry.name} (opens in a new tab)`}>
            {entry.actionLabel || "Open page"} <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>}
        </div>
      </div>
      {parameter && <details className="mt-1 text-sm">
        <summary className="w-fit cursor-pointer rounded py-1 font-medium text-[var(--g-emerald)]">
          {parameter === "pageKey" ? "Open by page key" : "Open by ID"}
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="w-full max-w-xs">
            <span className="mb-1 block text-xs text-[var(--g-muted-ink)]">{parameter === "pageKey" ? "Page key" : "Record ID"}</span>
            <input className={cn(field(), "h-10")} value={identifier} maxLength={160} autoComplete="off" spellCheck={false}
              onChange={event => setIdentifier(event.target.value)} />
          </label>
          {recordHref
            ? <a href={recordHref} target="_blank" rel="noopener noreferrer" className={cn(btn.light, btn.sm)}>Open record <ArrowUpRight aria-hidden="true" className="size-4" /></a>
            : <button type="button" disabled className={cn(btn.light, btn.sm)}>Open record</button>}
        </div>
      </details>}
    </li>
  );
}

export default function PageDirectory({ entries }: { entries: DirectoryEntry[] }) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState<DirectoryEntry["area"] | "All">("All");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = entries.filter(entry => {
    const searchable = `${entry.name} ${entry.path} ${entry.area}`.toLowerCase();
    return (area === "All" || entry.area === area) && terms.every(term => searchable.includes(term));
  });

  return (
    <div className="mx-auto max-w-6xl">
      <PageTitle lead="Page" fade="directory" lede="Open any website page or find its source file on GitHub for a redesign." />
      <div className="mb-5">
        <label className="relative block max-w-lg">
          <Search aria-hidden="true" className="pointer-events-none absolute top-4 left-4 size-4 text-[var(--g-muted-ink)]" />
          <span className="sr-only">Search pages by name or URL</span>
          <input type="search" placeholder="Search by page name or URL" className={cn(field(), "pl-11")}
            value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <div role="group" aria-label="Filter by site area" className="mt-4 flex flex-wrap gap-1.5">
          {(["All", ...areas] as const).map(item => (
            <button type="button" key={item} aria-pressed={area === item}
              className={cn(segment.item(area === item), area === item && "ring-1 ring-black/10")}
              onClick={() => setArea(item)}>{item === "All" ? "All pages" : item}</button>
          ))}
        </div>
      </div>
      <p role="status" className="mb-3 text-sm text-[var(--g-muted-ink)]">
        {matches.length} {matches.length === 1 ? "page" : "pages"}{matches.length !== entries.length && ` of ${entries.length}`}
      </p>
      {matches.length === 0 && <Panel><Empty title="No matching pages" icon={Search}
        action={<button type="button" className={cn(btn.light, btn.sm)} onClick={() => { setQuery(""); setArea("All"); }}>Clear filters</button>} /></Panel>}
      <div className="space-y-5">
        {areas.map(group => {
          const rows = matches.filter(entry => entry.area === group);
          if (!rows.length) return null;
          return <Panel key={group}>
            <PanelHead title={group}><span className="g-num text-sm text-[var(--g-muted-ink)]">{rows.length}</span></PanelHead>
            <ul className="divide-y divide-black/[0.07]">
              {rows.map(entry => <DirectoryRow key={entry.path} entry={entry} />)}
            </ul>
          </Panel>;
        })}
      </div>
    </div>
  );
}
