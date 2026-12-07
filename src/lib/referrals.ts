import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { authCookieOptions } from "@/lib/auth-cookies";
import { supabaseAdmin } from "@/lib/supabase";
import { provisionTradingAccountForPurchase, type PurchaseForProvisioning } from "@/lib/account-provisioning";
import {
  LEGACY_REF_COOKIES,
  REF_COOKIE,
  REWARD_CHECKOUT,
  isUuid,
  referralUrl,
  type ClaimResult,
  type ReferralSummary,
  type RewardOffer,
  type RewardReason,
} from "@/lib/referral-link";
import { DEVICE_COOKIE, DEVICE_COOKIE_OPTIONS, isDeviceId, newDeviceId } from "@/lib/network-signal";

/**
 * Server side of the single referral link. The rules live in the database
 * (supabase/migrations/20261125000000_unified_referral_link.sql; the contest reward
 * since 20261207210000_contest_free_access.sql); this file only moves values between
 * cookies, the session and those functions.
 */

type CookieStore = Awaited<ReturnType<typeof cookies>>;
export type ReferralKind = "link" | "contest";

export async function getSessionUser() {
  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // read-only in some render paths; the middleware refreshes the session anyway
        }
      },
    },
    cookieOptions: authCookieOptions,
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function resolveReferralCode(code: string, kind: ReferralKind): Promise<string | null> {
  const { data, error } = await supabaseAdmin.rpc("resolve_referral_code", { p_code: code, p_kind: kind });
  if (error) {
    console.error("resolve_referral_code failed:", error.message);
    return null;
  }
  return isUuid(data) ? data : null;
}

/** Someone opened a referral link: remember who sent them, count the click, and take them to sign-up. */
export async function referralRedirect(request: NextRequest, code: string, kind: ReferralKind) {
  const url = new URL("/login", request.nextUrl.origin);
  url.searchParams.set("mode", "signup");
  const referrer = await resolveReferralCode(code, kind);
  if (referrer) {
    // the code rides along in the address too, so the referral survives "Open in Chrome" from an app's
    // built-in browser (Google refuses to sign in there, and Chrome can't see its cookies); the proxy
    // turns it back into the cookie on /login
    url.searchParams.set("ref", code);
    if (kind === "contest") url.searchParams.set("via", "contest");
  }
  const response = NextResponse.redirect(url);
  // the browser gets its device id before it signs up, so sign-ups made in one browser can be told apart
  if (!isDeviceId(request.cookies.get(DEVICE_COOKIE)?.value)) response.cookies.set(DEVICE_COOKIE, newDeviceId(), DEVICE_COOKIE_OPTIONS);

  if (!referrer) return response;

  response.cookies.set({ name: REF_COOKIE, value: referrer, path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 90 });
  for (const name of LEGACY_REF_COOKIES) response.cookies.delete(name);

  const { error } = await supabaseAdmin.rpc("record_referral_click", { p_referrer: referrer });
  if (error) console.error("record_referral_click failed:", error.message);
  return response;
}

/**
 * After a login or sign-up, record the referral for a brand-new account (Google sign-ups
 * can't carry it in sign-up metadata; the database ignores existing accounts), then
 * forget it. Returns the referrer when this sign-up was recorded for them.
 */
export async function settleReferralCookie(userId: string, store: CookieStore): Promise<string | null> {
  const fresh = store.get(REF_COOKIE)?.value;
  let referrer = isUuid(fresh) ? fresh : null;
  if (!referrer) {
    const oldLink = store.get("tpp_affiliate")?.value;
    const oldContest = store.get("tpp_contest_ref")?.value;
    referrer = (oldLink && (await resolveReferralCode(oldLink, "link"))) || (oldContest && (await resolveReferralCode(oldContest, "contest"))) || null;
  }

  let recorded = false;
  if (referrer) {
    const { data, error } = await supabaseAdmin.rpc("attribute_referral", { p_user: userId, p_referrer: referrer });
    if (error) console.error("attribute_referral failed:", error.message);
    recorded = data === true;
  }

  forgetReferralCookies(store);
  return recorded ? referrer : null;
}

/** Drop the referral-link cookies (new and old names) once they have done their job. */
export function forgetReferralCookies(store: CookieStore) {
  for (const name of [REF_COOKIE, ...LEGACY_REF_COOKIES]) {
    if (store.has(name)) store.delete(name);
  }
}

export type ReferralTerms = { target: number; program: string; size: number };

/** The campaign terms from admin settings, with the current round's values as defaults. */
export async function getReferralTerms(): Promise<ReferralTerms> {
  const terms: ReferralTerms = { target: 10, program: "access", size: 100000 };
  try {
    const { data } = await supabaseAdmin
      .from("admin_settings")
      .select("key, value")
      .in("key", ["referral_reward_target", "referral_reward_program", "referral_reward_size"]);
    for (const row of data ?? []) {
      if (row.key === "referral_reward_target" && Number(row.value) > 0) terms.target = Math.round(Number(row.value));
      if (row.key === "referral_reward_program" && typeof row.value === "string" && row.value.trim()) terms.program = row.value.trim();
      if (row.key === "referral_reward_size" && Number(row.value) > 0) terms.size = Number(row.value);
    }
  } catch (error) {
    console.error("Referral terms unavailable, using defaults:", error);
  }
  return terms;
}

export async function getReferralSummary(userId: string): Promise<ReferralSummary | null> {
  const { data, error } = await supabaseAdmin.rpc("referral_summary", { p_user: userId });
  if (error) throw error;
  if (!data) return null;
  return { ...(data as Omit<ReferralSummary, "link">), link: referralUrl((data as { code: string }).code) };
}

/** What the reward functions in the database answer (private.referral_reward_state and friends). */
type RewardAnswer = {
  ok?: boolean;
  reason?: RewardReason | "size" | "unavailable";
  verified?: number;
  target?: number;
  program?: string;
  size?: number;
  note?: string | null;
  purchaseId?: string | null;
  orderId?: string | null;
};

/**
 * The Claim button. Once enough sign-ups count it sends the trader to checkout, where they pick the
 * account; nothing is created until they place that order. While every claim is reviewed, it asks
 * the team instead, and checkout opens once the claim is approved.
 */
export async function claimReferralReward(userId: string): Promise<ClaimResult> {
  const { data, error } = await supabaseAdmin.rpc("claim_referral_reward", { p_user: userId });
  if (error) {
    console.error("claim_referral_reward failed:", error.message);
    return { ok: false, reason: "error", message: "We couldn't process your claim. Please try again." };
  }

  const result = (data ?? {}) as RewardAnswer;
  if (result.ok) return { ok: true, checkoutUrl: REWARD_CHECKOUT, message: "Opening checkout…" };

  const verified = Number(result.verified) || 0;
  const target = Number(result.target) || 0;
  switch (result.reason) {
    case "not_enough":
      return { ok: false, reason: "not_enough", verified, target, message: `You have ${verified} of ${target} sign-ups that count.` };
    case "held":
      return {
        ok: false,
        reason: "held",
        verified,
        target,
        message:
          verified < target
            ? `Your claim is with our team. ${verified} of ${target} sign-ups count right now.`
            : "Thanks! Our team is checking your claim. Once it's approved, you choose your free account at checkout.",
      };
    case "rejected":
      return {
        ok: false,
        reason: "rejected",
        message: result.note ? `Your claim was declined: ${result.note}` : "Your claim was declined after review. Contact support if you think this is a mistake.",
      };
    case "already_claimed":
      return { ok: false, reason: "already_claimed", message: "You've already taken this reward." };
    default:
      return { ok: false, reason: "error", message: "We couldn't process your claim. Please try again." };
  }
}

/** Whether the reward checkout can give this trader the free account now. Writes nothing. */
export async function getRewardOffer(userId: string): Promise<RewardOffer | null> {
  const { data, error } = await supabaseAdmin.rpc("referral_reward_offer", { p_user: userId });
  if (error) {
    console.error("referral_reward_offer failed:", error.message);
    return null;
  }
  if (!data) return null;
  const offer = data as RewardAnswer;
  return {
    ok: offer.ok === true,
    reason: (offer.reason as RewardReason | undefined) ?? "not_enough",
    verified: Number(offer.verified) || 0,
    target: Number(offer.target) || 0,
    program: String(offer.program ?? ""),
    size: Number(offer.size) || 0,
    note: offer.note ?? null,
  };
}

export type RewardRefusal = RewardReason | "size" | "unavailable" | "error";

/** Why the reward order was refused, as the trader reads it. */
export const REWARD_REFUSAL: Record<RewardRefusal, string> = {
  checkout: "We couldn't create your free account. Please try again.",
  not_enough: "Not enough of your sign-ups count yet, so the free account isn't unlocked.",
  review: "Press Claim on the Contest page first: our team checks each claim before checkout.",
  held: "Your claim is still with our team. You'll get a notification when it's approved.",
  rejected: "Your claim was declined. Contact support if you think this is a mistake.",
  already_claimed: "You've already taken this reward.",
  size: "That account size isn't offered for this reward.",
  unavailable: "This reward isn't available right now. Please contact support.",
  error: "We couldn't create your free account. Please try again.",
};

export type RewardOrder = {
  size: number;
  /** entitlements as checkout priced them (quote.addOnKeys) */
  addOns: string[];
  /** pay-after-pass programs (Access): the fee due after passing; null for other programs */
  activationFee: number | null;
  platform: string | null;
  fullName: string;
  country: string | null;
  address: string | null;
};

export type RedeemResult = { ok: true; purchaseId: string; orderId: string } | { ok: false; reason: RewardRefusal };

/**
 * Takes the reward: in one transaction the database checks the trader may take it, creates the $0
 * order and closes this round's claim, so it is given once per person however often this runs.
 */
export async function redeemReferralReward(userId: string, order: RewardOrder): Promise<RedeemResult> {
  const { data, error } = await supabaseAdmin.rpc("redeem_referral_reward", {
    p_user: userId,
    p_size: order.size,
    p_addons: order.addOns,
    p_activation_fee: order.activationFee,
    p_platform: order.platform,
    p_full_name: order.fullName,
    p_country: order.country,
    p_address: order.address,
  });
  if (error) {
    console.error("redeem_referral_reward failed:", error.message);
    return { ok: false, reason: "error" };
  }
  const result = (data ?? {}) as RewardAnswer;
  if (result.ok && isUuid(result.purchaseId) && result.orderId) return { ok: true, purchaseId: result.purchaseId, orderId: result.orderId };
  const reason = result.reason && result.reason in REWARD_REFUSAL && result.reason !== "checkout" ? result.reason : "error";
  return { ok: false, reason };
}

export type ClaimDecision = "approve" | "reject" | "reset";

/**
 * Admin decision on a claim of this round: 'approve' lets the trader take the reward at checkout
 * (it creates nothing), 'reject' declines it with a note the trader sees, 'reset' lets them claim
 * again. The trader is told either way.
 */
export async function reviewReferralClaim(userId: string, adminId: string, decision: ClaimDecision, note?: string | null) {
  const { data, error } = await supabaseAdmin.rpc("review_referral_claim", { p_user: userId, p_admin: adminId, p_decision: decision, p_note: note?.trim() || null });
  if (error) throw new Error(error.message);
  const result = data as { ok: boolean; reason?: string };
  if (!result.ok) {
    return { ok: false, message: result.reason === "already_claimed" ? "This reward was already taken." : "There is no claim to review." };
  }

  if (decision === "approve") {
    await supabaseAdmin.from("user_notifications").insert({
      user_id: userId,
      type: "contest_reward",
      title: "Your contest claim is approved",
      body: "Open the Contest page and press Claim to choose your free account.",
      link: "/dashboard/contest",
    });
    return { ok: true, message: "Approved. The trader chooses the account at checkout." };
  }
  if (decision === "reject") {
    await supabaseAdmin.from("user_notifications").insert({
      user_id: userId,
      type: "contest_reward",
      title: "Contest claim declined",
      body: note?.trim() ? note.trim().slice(0, 140) : "Too many of your sign-ups failed our checks.",
      link: "/dashboard/contest",
    });
    return { ok: true, message: "Claim declined." };
  }
  return { ok: true, message: "The trader can claim again." };
}

/**
 * A reward order whose trading account the platform couldn't create at checkout gets it here. This
 * grants nothing: the reward is only taken at checkout. Called on dashboard visits and by the
 * Contest page. Returns true when an account was created.
 */
export async function settlePendingReward(userId: string): Promise<boolean> {
  const { data: purchase, error } = await supabaseAdmin.rpc("settle_referral_reward", { p_user: userId });
  if (error) {
    console.error("settle_referral_reward failed:", error.message);
    return false;
  }
  if (!purchase || typeof purchase !== "object") return false;
  try {
    return (await provisionTradingAccountForPurchase(purchase as PurchaseForProvisioning)).created;
  } catch (err) {
    console.error("Pending referral reward could not be provisioned:", err);
    return false;
  }
}
