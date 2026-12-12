"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Megaphone, X } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { ANNOUNCEMENTS_PATH, type AnnouncementBanner } from "@/lib/broadcasts";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { btn } from "./glass";

export function DashboardAnnouncementBanner({
  campaign,
  onDismissed,
}: {
  campaign: AnnouncementBanner;
  onDismissed: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const [dismissState, setDismissState] = useState<"ready" | "saving" | "failed">("ready");
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const summaryId = useId();
  const href = `${ANNOUNCEMENTS_PATH}/${campaign.id}`;
  const showPopup = campaign.show_popup === true;

  useEffect(() => {
    if (!campaign.expires_at) return;
    const deadline = Date.parse(campaign.expires_at);
    if (!Number.isFinite(deadline)) return;
    let timer: number;
    function checkEndTime() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) setHidden(true);
      else timer = window.setTimeout(checkEndTime, Math.min(remaining, 2_147_483_647));
    }
    timer = window.setTimeout(checkEndTime, Math.max(0, Math.min(deadline - Date.now(), 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [campaign.expires_at]);

  useEffect(() => {
    if (!showPopup || hidden) return;
    const dialog = dialogRef.current;
    if (!dialog || (campaign.expires_at && Date.parse(campaign.expires_at) <= Date.now())) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [campaign.expires_at, hidden, showPopup]);

  async function dismiss() {
    if (dismissState === "saving") return;
    setDismissState("saving");
    const { error } = await supabase.rpc("dismiss_broadcast_banner", { p_broadcast_id: campaign.id });
    if (error) {
      setDismissState("failed");
      return;
    }
    setHidden(true);
    onDismissed();
  }

  if (hidden) return null;

  if (showPopup) {
    return (
      <dialog ref={dialogRef} aria-labelledby={titleId} aria-describedby={summaryId}
        onCancel={(event) => {
          event.preventDefault();
          void dismiss();
        }}
        className="g-card-dark g-hair fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-[31rem] overflow-y-auto rounded-[30px] p-0 text-left text-white shadow-2xl backdrop:bg-[#080d0b]/70 backdrop:backdrop-blur-[6px]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(ellipse_at_top_right,rgba(203,251,69,0.16),transparent_72%)]" />
        <div className="relative px-6 pt-7 pb-6 sm:px-8 sm:pt-8 sm:pb-7">
          <button type="button" autoFocus aria-label="Dismiss offer" disabled={dismissState === "saving"}
            onClick={() => void dismiss()}
            className="absolute top-4 right-4 grid h-11 w-11 cursor-pointer place-items-center rounded-full bg-white/[0.08] text-white/80 ring-1 ring-white/10 hover:bg-white/[0.15] focus-visible:outline-2 focus-visible:outline-[var(--g-lime)] disabled:cursor-wait">
            <X aria-hidden="true" className="h-[18px] w-[18px]" />
          </button>
          <span className="grid h-12 w-12 place-items-center rounded-[16px] bg-[var(--g-lime)]/15 text-[var(--g-lime)] ring-1 ring-[var(--g-lime)]/30">
            <Megaphone aria-hidden="true" className="h-5 w-5" />
          </span>
          <h2 id={titleId} className="mt-5 text-[clamp(1.6rem,5vw,2.25rem)] leading-tight font-semibold tracking-[-0.055em] [overflow-wrap:anywhere]">
            {campaign.title}
          </h2>
          <p id={summaryId} className="mt-3 text-[14px] leading-relaxed whitespace-pre-line text-white/75 [overflow-wrap:anywhere]">
            {campaign.summary}
          </p>
          {dismissState === "failed" && (
            <p role="status" className="mt-3 text-[13px] text-white/85">Couldn’t dismiss the offer. Try again.</p>
          )}
          <Link href={href} prefetch={false} className={cn(btn.lime, "mt-6 w-full justify-center sm:w-auto")}
            onNavigate={(event) => {
              event.preventDefault();
              if (dismissState === "saving") return;
              // Record the dismissal before navigating away from the dashboard.
              void dismiss().then(() => router.push(href));
            }}>
            View announcement <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </dialog>
    );
  }

  return (
    <section aria-label="Featured announcement" className="mx-4 mt-5 sm:mx-6 lg:mx-8">
      <div className="g-card-dark g-hair relative grid gap-4 overflow-hidden rounded-[24px] px-4 py-4 pr-14 sm:grid-cols-[1fr_auto] sm:items-center sm:px-5 sm:pr-16">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-white/[0.09] text-[var(--g-lime)] ring-1 ring-white/10">
            <Megaphone aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-[15px] leading-snug font-semibold tracking-[-0.02em] text-white [overflow-wrap:anywhere]">
              {campaign.title}
            </h2>
            <p className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-white/70 [overflow-wrap:anywhere]">
              {campaign.summary}
            </p>
            {dismissState === "failed" && (
              <p role="status" className="mt-1 text-[12px] text-white/80">Couldn’t dismiss the banner. Try again.</p>
            )}
          </div>
        </div>
        <Link href={href} prefetch={false}
          className={cn(btn.lime, btn.sm, "justify-self-start")}>
          View announcement <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
        <button
          type="button"
          aria-label="Dismiss announcement banner"
          disabled={dismissState === "saving"}
          onClick={() => void dismiss()}
          className="absolute top-3 right-3 grid h-10 w-10 cursor-pointer place-items-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[var(--g-lime)] disabled:cursor-wait"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
