"use client";
import { useState, useEffect } from "react";
export function Countdown({ to }: { to: string }) {
  const [seconds, set] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => set(Math.max(0, Math.ceil((Date.parse(to) - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [to]);
  if (seconds == null) return <span>Checking cycle…</span>;
  if (!seconds)
    return (
      <a className="underline" href="/dashboard/payouts">
        Recheck payout requirements
      </a>
    );
  return (
    <span className="tabular-nums">
      {Math.floor(seconds / 86400)}d {Math.floor((seconds % 86400) / 3600)}h {Math.floor((seconds % 3600) / 60)}m{" "}
      {seconds % 60}s
    </span>
  );
}
