"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { CircleCheck, Gift, ShoppingCart, X } from "lucide-react";
import Link from "@/components/IntentLink";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { money, orderLabel, payOrder } from "@/lib/order-payment";
import { Notice, btn } from "./glass";

type CheckoutState = {
  order: { order_id: string; program_key: string; account_size: number; amount: number; created_at: string } | null;
  offer: { code: string; discount_pct: number; bonus_account: boolean; program_key: string; account_size: number; expires_at: string } | null;
};

const until = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const checkoutPath = (programKey: string, size: number, code?: string) =>
  `/dashboard/new-challenge?program=${encodeURIComponent(programKey)}&size=${size}${code ? `&code=${encodeURIComponent(code)}` : ""}`;

/**
 * The trader's unpaid order (from the last 7 days) and any personal offer for it, at the top of the
 * dashboard. Also answers the return from the payment page (?success=true / ?canceled=true).
 */
export function CheckoutOfferBanner() {
  const params = useSearchParams();
  const returned = params.get("success") === "true" ? "success" : params.get("canceled") === "true" ? "canceled" : null;
  const [state, setState] = useState<CheckoutState | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void supabase.rpc("my_checkout_offer").then(({ data, error: rpcError }) => {
      if (alive && !rpcError && data) setState(data as CheckoutState);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (hidden) return null;

  const offer = state?.offer ?? null;
  const order = state?.order ?? null;

  if (returned === "success" && !offer) {
    return (
      <Notice tone="emerald" icon={CircleCheck} className="mb-6">
        Thank you. Your payment is being confirmed by the network. Your account appears on this page as soon as it is.
      </Notice>
    );
  }
  if (!offer && !order) return null;

  const pay = async () => {
    if (!order) return;
    setBusy(true);
    setError(null);
    const message = await payOrder(order.order_id);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  let icon = ShoppingCart;
  let title: string;
  let text: string;
  let action: ReactNode;
  if (offer) {
    const account = orderLabel(offer.program_key, offer.account_size);
    const program = orderLabel(offer.program_key, null);
    const pct = Math.round(Number(offer.discount_pct));
    icon = Gift;
    if (offer.bonus_account) {
      title = "Buy one, get one free";
      text = `Pay for a ${account} account with code ${offer.code} and get a second ${account} account free. The free account takes the place of the account reset. One use, until ${until(offer.expires_at)}.`;
    } else {
      title = `${pct}% off your ${program} account`;
      text = `Your code ${offer.code} takes ${pct}% off the fee of any ${program} account. It works once, only on your account, until ${until(offer.expires_at)}.`;
    }
    action = (
      <Link href={checkoutPath(offer.program_key, offer.account_size, offer.code)} prefetch={false} className={cn(btn.lime, btn.sm)}>
        Use my code
      </Link>
    );
  } else {
    const o = order!;
    title = `Your ${orderLabel(o.program_key, o.account_size)} order is waiting for payment`;
    text = `${returned === "canceled" ? "You left the payment page before paying. " : ""}Order ${o.order_id}, ${money(o.amount)}. It's saved, so you can finish the payment now.`;
    action = (
      <>
        <button type="button" onClick={() => void pay()} disabled={busy} className={cn(btn.lime, btn.sm)}>
          {busy ? "Opening…" : "Pay now"}
        </button>
        <Link href={checkoutPath(o.program_key, o.account_size)} prefetch={false} className={cn(btn.light, btn.sm)}>
          Change order
        </Link>
      </>
    );
  }
  const Icon = icon;

  return (
    <section aria-label="Your order" className="mb-6">
      <div className="g-card-dark g-hair relative grid gap-4 overflow-hidden rounded-[24px] px-4 py-4 pr-14 sm:grid-cols-[1fr_auto] sm:items-center sm:px-5 sm:pr-16">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-white/[0.09] text-[var(--g-lime)] ring-1 ring-white/10">
            <Icon aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.02em] text-white">{title}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-white/70">{text}</p>
            {error ? <p role="alert" className="mt-1 text-[12.5px] text-white/90">{error}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 justify-self-start">{action}</div>
        <button
          type="button"
          aria-label="Hide"
          onClick={() => setHidden(true)}
          className="absolute top-3 right-3 grid h-10 w-10 cursor-pointer place-items-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[var(--g-lime)]"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
