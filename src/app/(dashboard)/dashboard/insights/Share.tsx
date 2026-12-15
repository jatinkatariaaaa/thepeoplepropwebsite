"use client";
import { useState, useTransition } from "react";
import { shareMetrics } from "./actions";
import { btn } from "@/components/dashboard/glass";
export function Share({ account, initial }: { account: string; initial: string | null }) {
  const [token, set] = useState(initial),
    [busy, run] = useTransition(),
    [message, notify] = useState("");
  const href = token ? "/performance/" + token : "";
  const save = (enable: boolean) =>
    run(async () => {
      if (
        enable &&
        !window.confirm(
          "Anyone with this link will see the current account status, phase, net P&L, wins, profit factor, trade count and milestones. A new link revokes the previous one. Continue?",
        )
      )
        return;
      notify("");
      try {
        const result = await shareMetrics(account, enable);
        if (result.error) {
          notify("Update failed. Refresh to confirm the link status.");
          return;
        }
        set(result.token ?? null);
        notify(enable ? "Link created." : "Access revoked.");
      } catch {
        notify("Refresh to confirm the link status.");
      }
    });
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {token && (
        <>
          <a target="_blank" rel="noreferrer" href={href} className="underline">
            Preview profile
          </a>
          <button
            className={btn.light}
            disabled={busy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(location.origin + href);
                notify("Link copied.");
              } catch {
                notify(location.origin + href);
              }
            }}
          >
            Copy link
          </button>
        </>
      )}
      <button className={btn.light} disabled={busy} onClick={() => save(true)}>
        {token ? "Replace link" : "Create share link"}
      </button>
      {token && (
        <button disabled={busy} className="text-red-500" onClick={() => save(false)}>
          Revoke
        </button>
      )}
      <span role="status" className="break-all">
        {message}
      </span>
    </div>
  );
}
