import type { FormEvent, ReactNode } from "react";
export type Submit = (e: FormEvent<HTMLFormElement>) => void;
export const panel = "rounded-3xl bg-white/80 border border-white shadow-sm p-5 sm:p-6 min-w-0";
export const input =
  "mt-1 w-full min-w-0 rounded-xl bg-white px-3 py-2.5 border border-black/15 text-sm font-normal";
export const btn =
  "inline-flex items-center rounded-full bg-[#ceff50] px-5 py-3 font-semibold text-sm hover:brightness-95";
export function Metrics({ items }: { items: [string, ReactNode, ReactNode][] }) {
  return (
    <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {items.map(([name, value, note], i) => (
        <div key={name} className={i === 0 ? "rounded-3xl bg-[#102f26] text-white p-6" : panel}>
          <div className="text-xs font-semibold opacity-80">{name}</div>
          <div
            className={
              "my-2 text-2xl break-words font-semibold tabular-nums tracking-tight " +
              (!i ? "text-[#ceff50]" : "")
            }
          >
            {value}
          </div>
          <div className="text-xs opacity-80">{note}</div>
        </div>
      ))}
    </div>
  );
}
