"use client";

import { useEffect, type RefObject } from "react";
import { supabase } from "@/lib/supabase";

type Reply = { id: string; sender_role: string; trader_read_at?: string | null };

export function useReadReceipts(
  thread: RefObject<HTMLDivElement | null>,
  ticket: string | null,
  messages: Reply[],
  clearBadge: (ticket: string) => void,
) {
  useEffect(() => {
    const list = thread.current;
    if (!ticket || !list) return;
    const pending = new Set(Array.from(list.querySelectorAll<HTMLElement>("[data-unseen-reply]")));
    if (!pending.size) return;
    const ticketId = ticket;
    let timer = 0;
    let disposed = false;
    let saving = false;
    const visible = (el: HTMLElement) => {
      if (document.visibilityState !== "visible" || !document.hasFocus() || !el.isConnected) return false;
      const box = el.getBoundingClientRect();
      const clip = list.getBoundingClientRect();
      const top = Math.max(0, box.top, clip.top);
      const bottom = Math.min(window.innerHeight, box.bottom, clip.bottom);
      const left = Math.max(0, box.left, clip.left);
      const right = Math.min(window.innerWidth, box.right, clip.right);
      if (right <= left || bottom <= top || bottom - top < Math.min(box.height, clip.height, window.innerHeight) / 2) return false;
      return el.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    };
    // Only count a reply after it stays in view. A hidden tab, overlay or fast scroll cancels the timer.
    const schedule = (delay = 700) => {
      clearTimeout(timer);
      if (disposed || saving || !pending.size) return;
      const shown = Array.from(pending).filter(visible).slice(0, 50);
      if (!shown.length) return;
      timer = window.setTimeout(async () => {
        const rows = shown.filter(visible);
        if (disposed || !rows.length) return;
        saving = true;
        let retry = false;
        try {
          const { data, error } = await supabase.rpc("read_support_replies", {
            p_ticket: ticketId,
            p_ids: rows.map((el) => el.dataset.unseenReply),
          });
          if (error) throw error;
          rows.forEach((row) => pending.delete(row));
          if (!disposed && data === true) clearBadge(ticketId);
        } catch {
          retry = true;
        } finally {
          saving = false;
          if (!disposed) schedule(retry ? 15000 : 700);
        }
      }, delay);
    };
    const refresh = () => schedule();
    const observer = new IntersectionObserver(refresh, { threshold: [0, 0.5, 1] });
    pending.forEach((row) => observer.observe(row));
    window.addEventListener("focus", refresh);
    window.addEventListener("blur", refresh);
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", refresh);
    const retry = window.setInterval(refresh, 15000);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearInterval(retry);
      observer.disconnect();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("blur", refresh);
      document.removeEventListener("visibilitychange", refresh);
      document.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", refresh);
    };
  }, [thread, ticket, messages, clearBadge]);
}
