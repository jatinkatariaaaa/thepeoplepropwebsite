import { supabaseAdmin } from "@/lib/supabase";
import { buildQuote, type CouponInfo, type Quote } from "@/lib/pricing";
import { isProgramKey } from "@/data/catalogue";
import type { ProgramKey } from "@/data/programs";
import { couponAccountMismatch, couponAppliesToAccount } from "@/lib/coupon-eligibility";
import { getAdminRole } from "@/lib/admin-auth";

/**
 * Server-side pricing for an order. Everything that affects the amount is read
 * from Supabase here: the fee for the size, the platform surcharge, the coupon.
 */

export class CheckoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface OrderRequest {
  programKey: string;
  accountSize: number;
  addOns?: string[];
  platform?: string | null;
  promoCode?: string | null;
  /** The contest reward order: the start fee is waived and promo codes don't apply. */
  startFeeWaived?: boolean;
  /**
   * The signed-in trader. A personal code (tpp_coupons.user_id) works only for its owner, an admins-only code
   * only for an admin account, and a checkout-recovery code (TPP50, TPPBOGO) only for a trader it was sent to.
   */
  userId?: string | null;
}

async function loadCoupon(code: unknown, programKey: string, size: number, userId: string | null): Promise<CouponInfo | null> {
  const couponCode = String(code || "").trim().toUpperCase();
  if (!couponCode) return null;

  const { data: coupon, error } = await supabaseAdmin.from("tpp_coupons").select("*").eq("code", couponCode).maybeSingle();
  if (error || !coupon || !coupon.is_active) throw new CheckoutError("That promo code is not valid.");
  // someone else's personal code reads as an unknown code
  if (coupon.user_id && coupon.user_id !== userId) throw new CheckoutError("That promo code is not valid.");
  // the owner's own codes (FREE4ALL, BHADU100): only accounts with admin access
  if (coupon.admins_only === true && !(userId && (await getAdminRole(userId)))) throw new CheckoutError("That promo code is not valid.");
  // TPP50 / TPPBOGO: the same code for every trader the checkout reminders reach, but it works only for a trader
  // it was sent to, on the account in their offer, once, until their offer ends
  if (coupon.source === "checkout_recovery") {
    const { data: invited } = userId
      ? await supabaseAdmin.rpc("checkout_recovery_code_ok", { p_user_id: userId, p_code: couponCode, p_program_key: programKey, p_account_size: size })
      : { data: false };
    if (invited !== true) throw new CheckoutError("That promo code is not valid for this account.");
  }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) throw new CheckoutError("That promo code has expired.");
  if (coupon.max_uses != null && Number(coupon.current_uses || 0) >= Number(coupon.max_uses)) throw new CheckoutError("That promo code has reached its usage limit.");

  const eligibility = {
    programKey: coupon.challenge_specific || coupon.challenge_key || null,
    accounts: coupon.eligible_accounts ?? null,
  };
  if (!couponAppliesToAccount(eligibility, programKey, size)) throw new CheckoutError(couponAccountMismatch);

  return {
    code: couponCode,
    discountPct: Math.max(0, Math.min(100, Number(coupon.discount_pct) || 0)),
    freeEvaluation: Boolean(coupon.free_evaluation) && Number(coupon.discount_pct) >= 100,
    grantsAddons: Array.isArray(coupon.grants_addons) ? coupon.grants_addons.map(String) : [],
    eligibility,
    bonusAccount: coupon.bonus_account === true,
  };
}

export async function quoteOrder(req: OrderRequest) {
  if (!isProgramKey(req.programKey)) throw new CheckoutError("Unknown account type.");
  const size = Number(req.accountSize);
  if (!Number.isFinite(size) || size <= 0) throw new CheckoutError("Choose an account size.");

  const { data: program } = await supabaseAdmin.from("tpp_programs").select("*").eq("key", req.programKey).maybeSingle();
  if (!program || program.is_active === false) throw new CheckoutError("This account type is not on sale right now.");

  const { data: feeRow } = await supabaseAdmin.from("tpp_program_fees").select("fee").eq("program_key", req.programKey).eq("account_size", size).maybeSingle();
  if (!feeRow) throw new CheckoutError("That account size is not offered for this account type.");

  let platformExtraPct = 0;
  let platformName: string | null = null;
  const { data: platforms } = await supabaseAdmin.from("tpp_platforms").select("name, extra_fee_pct").eq("is_active", true).order("created_at");
  const chosen = (platforms ?? []).find((p) => p.name === req.platform) ?? (platforms ?? [])[0];
  if (chosen) {
    platformExtraPct = Number(chosen.extra_fee_pct) || 0;
    platformName = chosen.name;
  }

  const coupon = req.startFeeWaived ? null : await loadCoupon(req.promoCode, req.programKey, size, req.userId ?? null);
  const quote = buildQuote({
    programKey: req.programKey as ProgramKey,
    size,
    base: Number(feeRow.fee),
    addOnKeys: (req.addOns ?? []).map(String),
    platformExtraPct,
    coupon,
    payAfterPass: Boolean(program.pay_after_pass),
    upfrontFee: program.upfront_fee,
    startFeeWaived: req.startFeeWaived,
  });
  return { quote, program, platformName, coupon };
}

export async function redeemCoupon(code: string | null) {
  if (!code) return;
  const { data: coupon } = await supabaseAdmin.from("tpp_coupons").select("id, current_uses").eq("code", code).maybeSingle();
  if (coupon) await supabaseAdmin.from("tpp_coupons").update({ current_uses: Number(coupon.current_uses || 0) + 1 }).eq("id", coupon.id);
}

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://thepeopleprop.live").replace(/\/$/, "");

/** Creates a NOWPayments invoice and returns its hosted payment page. */
export async function createInvoice(o: { amount: number; orderId: string; description: string; email?: string | null }): Promise<string> {
  const apiKey = process.env.NOWPAYMENTS_API_KEY || process.env.NOWPAYMENTS_KEY;
  if (!apiKey) throw new CheckoutError("Payments are not configured yet. Please contact support.", 503);

  const res = await fetch("https://api.nowpayments.io/v1/invoice", {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      price_amount: o.amount,
      price_currency: "usd",
      order_id: o.orderId,
      order_description: o.description,
      success_url: `${siteUrl()}/dashboard?success=true`,
      cancel_url: `${siteUrl()}/dashboard?canceled=true`,
      ipn_callback_url: `${siteUrl()}/api/nowpayments-ipn`,
      customer_email: o.email || undefined,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { invoice_url?: string; message?: string };
  if (!res.ok || !data.invoice_url) throw new CheckoutError(data.message || "Could not create the payment invoice.", 502);
  return data.invoice_url;
}

export const newOrderId = (prefix = "ORD") => `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;

/** An unpaid order's payment page is reused for this long. After that "Pay now" makes a new order at today's price. */
export const INVOICE_REUSE_MS = 24 * 60 * 60 * 1000;

/** A stored order's add-ons as checkout input: the included reset is worked out again from the size. */
export const orderAddOnInput = (addons: unknown): string[] =>
  Array.isArray(addons) ? addons.map(String).filter((key) => key !== "free-retry-included") : [];

export type StoredOrder = {
  order_id: string;
  program_key: string | null;
  account_size: number | string | null;
  price_amount: number | string | null;
  promo_code: string | null;
  platform: string | null;
  addons: unknown;
  invoice_url?: string | null;
  created_at: string;
};

const keyList = (value: unknown) => (Array.isArray(value) ? value.map(String).sort().join(",") : "");

/** True when a stored order is the same purchase as this quote, at the same price. */
export function sameOrder(order: StoredOrder, quote: Quote, platformName: string | null) {
  return (
    order.program_key === quote.programKey &&
    Number(order.account_size) === quote.size &&
    Number(order.price_amount) === quote.dueToday &&
    (order.promo_code ?? null) === quote.couponCode &&
    (order.platform ?? null) === platformName &&
    keyList(order.addons) === keyList(quote.addOnKeys)
  );
}

/**
 * The trader's unpaid order for this same purchase whose payment page is still recent, if any. Paying
 * that one instead of opening another keeps one order per purchase.
 */
export async function findOpenOrder(userId: string, quote: Quote, platformName: string | null, now = Date.now()) {
  const { data, error } = await supabaseAdmin
    .from("purchases")
    .select("order_id, program_key, account_size, price_amount, promo_code, platform, addons, invoice_url, created_at")
    .eq("user_id", userId)
    .eq("payment_status", "pending")
    .eq("kind", "challenge")
    .eq("payment_method", "crypto")
    .eq("program_key", quote.programKey)
    .eq("account_size", quote.size)
    .not("invoice_url", "is", null)
    .gte("created_at", new Date(now - INVOICE_REUSE_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) {
    console.error("Open order lookup failed:", error.message);
    return null;
  }
  return ((data ?? []) as StoredOrder[]).find((order) => sameOrder(order, quote, platformName)) ?? null;
}
