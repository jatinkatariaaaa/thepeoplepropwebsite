import { programs } from "@/data/programs";
import { supabase } from "@/lib/supabase";

/** "1-Step $25K": how an order is named on the dashboard. */
export function orderLabel(programKey: string | null | undefined, size: number | string | null | undefined) {
  const label = programs.find((p) => p.key === programKey)?.shortLabel ?? programKey ?? "Account";
  const n = Number(size);
  return Number.isFinite(n) && n > 0 ? `${label} $${n >= 1000 ? `${n / 1000}K` : n}` : label;
}

export const money = (n: number | string | null | undefined) => {
  const v = Number(n) || 0;
  return v === 0 ? "Free" : `$${v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/**
 * "Pay now" on an unpaid order: opens its payment page (or, for an older order, a new order at today's
 * price; or checkout, when the price or code has changed). Returns an error to show when it can't.
 */
export async function payOrder(orderId: string): Promise<string | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      body: JSON.stringify({ kind: "resume", orderId }),
    });
    const data = (await res.json().catch(() => ({}))) as { invoice_url?: string; redirect?: string; error?: string };
    const next = data.invoice_url || data.redirect;
    if (next) {
      window.location.href = next;
      return null;
    }
    return data.error || "The payment page could not be opened. Please try again.";
  } catch {
    return "Something went wrong. Please try again.";
  }
}
