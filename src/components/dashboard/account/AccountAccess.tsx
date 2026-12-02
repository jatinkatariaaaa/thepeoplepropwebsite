"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Key, Share2, Smartphone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { TERMINAL_HOST, terminalAddress, terminalLink } from "@/lib/terminal-link";
import { Panel, btn } from "../glass";

export type AccessAccount = {
  id?: string;
  login?: string | null;
  terminal_account_id?: string | null;
  starting_balance?: number | string | null;
  program_key?: string | null;
  label?: string | null;
};

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.thepeopleprop.live").replace(/\/+$/, "");

/** Who is signed in, for the login line: their email and whether they joined with Google. */
function useViewer() {
  const [viewer, setViewer] = useState<{ email: string | null; google: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!alive || !session?.user) return;
      const meta = session.user.app_metadata ?? {};
      const providers: string[] = Array.isArray(meta.providers) ? meta.providers : meta.provider ? [String(meta.provider)] : [];
      setViewer({ email: session.user.email ?? null, google: providers.includes("google") && !providers.includes("email") });
    });
    return () => {
      alive = false;
    };
  }, []);
  return viewer;
}

function Field({ label, value, copyValue, mono }: { label: string; value: string; copyValue?: string; mono?: boolean }) {
  const { copied, copy } = useCopyToClipboard();
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-[16px] bg-black/[0.03] px-3.5 py-3 ring-1 ring-black/[0.04]">
      <div className="min-w-0 flex-1">
        <dt className="text-[10.5px] font-medium tracking-[0.08em] text-black/45 uppercase">{label}</dt>
        <dd className={cn("mt-0.5 text-[14px] font-semibold break-all text-[var(--g-ink)]", mono && "font-mono text-[13px]")}>{value}</dd>
      </div>
      {copyValue ? (
        <button
          type="button"
          onClick={() => void copy(copyValue)}
          aria-label={`Copy ${label.toLowerCase()}`}
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-white/80 text-[var(--g-ink)] ring-1 ring-black/10 transition-colors hover:bg-white"
        >
          {copied ? <Check className="h-4 w-4 text-[var(--g-emerald)]" /> : <Copy className="h-4 w-4" />}
        </button>
      ) : null}
    </div>
  );
}

/** The Share and Credentials buttons of an account page. */
export function AccountButtons({ open, onToggle, account }: { open: boolean; onToggle: () => void; account: AccessAccount }) {
  const { copied, copy } = useCopyToClipboard();
  const size = Number(account.starting_balance);
  const what = `${Number.isFinite(size) && size > 0 ? `$${size.toLocaleString("en-US")} ` : ""}${account.label || "funding challenge"}`.trim();

  const share = async () => {
    const text = `I'm trading a ${what} with The People Prop.`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "The People Prop", text, url: SITE_URL });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    await copy(`${text} ${SITE_URL}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void share()} className={cn(btn.light, btn.sm)}>
        {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
        {copied ? "Copied" : "Share"}
      </button>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls="account-credentials" className={cn(open ? btn.ink : btn.light, btn.sm)}>
        <Key className="h-4 w-4" />
        Credentials
      </button>
    </div>
  );
}

/** How to log in to this account: TPP Terminal with the website login, no MetaTrader password. */
export function CredentialsPanel({ account, onClose }: { account: AccessAccount; onClose: () => void }) {
  const viewer = useViewer();
  const terminalId = account.terminal_account_id || null;
  const login = account.login && account.login !== "sso" ? account.login : terminalId || account.id || "";

  return (
    <Panel id="account-credentials" className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--g-ink)]">How to log in</h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-[var(--g-muted-ink)]">
            This account trades on TPP Terminal, our own web platform. It runs in the browser on your phone or computer, with nothing to install. We don&apos;t use MetaTrader (MT4/MT5), so there is no separate MT5 login or password: you sign in with your website account.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close credentials"
          className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--g-muted-ink)] transition-colors hover:bg-black/[0.05] hover:text-[var(--g-ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Field label="Platform" value="TPP Terminal (web)" />
        <Field label="Terminal address" value={TERMINAL_HOST} copyValue={terminalAddress(terminalId)} />
        <Field label="Login" value={viewer?.email ?? "Your website account"} copyValue={viewer?.email ?? undefined} />
        <Field
          label="Password"
          value={viewer?.google ? "None: choose Continue with Google" : "Your website password"}
        />
        <Field label="Account ID" value={login} copyValue={login || undefined} mono />
        <Field label="Server" value="TPP-Terminal" />
      </dl>

      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <a href={terminalLink(terminalId)} target="_blank" rel="noopener" className={cn(btn.ink, btn.sm, "justify-center")}>
          <ExternalLink className="h-4 w-4" />
          Open terminal
        </a>
        <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-[var(--g-muted-ink)]">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            On your phone, open the terminal and use your browser&apos;s <b className="font-semibold text-[var(--g-ink)]">Add to Home screen</b> to keep it like an app.
            {viewer?.google ? " If the terminal asks you to sign in, choose Continue with Google." : ""}
          </span>
        </p>
      </div>
    </Panel>
  );
}
