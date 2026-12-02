"use client";

import type { ReactNode } from "react";
import { ArrowRight, Check, Copy, LifeBuoy, Mail } from "lucide-react";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

export const SUPPORT = "support@thepeopleprop.com";

export function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden="true">
      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.5.5 0 0 1 .171.325c.016.093.036.306.02.473-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
    </svg>
  );
}

/** A channel card. Handles without a confirmed URL are copyable instead of linked. */
export function Channel({ icon, label, primary, detail, link }: { icon: ReactNode; label: string; primary: string; detail: string; link?: string }) {
  const { copied, copy } = useCopyToClipboard();
  const inner = (
    <>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-white/[0.07] text-[var(--g-lime)] ring-1 ring-white/10">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12.5px] text-white/45">{label}</span>
        <span className="block truncate text-[16px] font-semibold text-white">{primary}</span>
        <span className="block text-[12.5px] text-white/45">{detail}</span>
      </span>
    </>
  );
  if (link)
    return (
      <a href={link} className="g-glass g-hair group flex items-center gap-4 rounded-[24px] p-4 transition-colors hover:bg-white/[0.06]">
        {inner}
        <ArrowRight className="h-4 w-4 text-white/40 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
      </a>
    );
  return (
    <div className="g-glass g-hair flex items-center gap-4 rounded-[24px] p-4">
      {inner}
      <button type="button" onClick={() => copy(primary)} aria-label={`Copy ${label} handle`} className="grid h-10 w-10 place-items-center rounded-full bg-white/[0.07] text-white/70 transition-colors hover:text-white">
        {copied ? <Check className="h-4 w-4 text-[var(--g-lime)]" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** The three ways to reach the team, as the contact page lists them. */
export function SupportChannels() {
  return (
    <>
      <Channel icon={<Mail className="h-[18px] w-[18px]" />} label="Email" primary={SUPPORT} detail="All inquiries · 4h SLA" link={`mailto:${SUPPORT}`} />
      <Channel icon={<TelegramIcon />} label="Telegram" primary="@thepeopleprop" detail="Instant replies · 24/7" />
      <Channel icon={<LifeBuoy className="h-[18px] w-[18px]" />} label="Support ticket" primary="Dashboard → Support" detail="A person replies in your dashboard" link="/dashboard/support?new=1" />
    </>
  );
}
