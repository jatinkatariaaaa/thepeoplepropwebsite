import type { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { REF_COOKIE, isUuid } from "@/lib/referral-link";
import { DEVICE_COOKIE, readSignal, recordAccountSignal } from "@/lib/network-signal";
import { partnerCookie } from "@/lib/partner-referral";

/**
 * The proxy's part of the referral link, kept small because it ships with the proxy.
 *
 * - A signed-in browser that still holds the link cookie had its sign-up miss /auth/callback, where the
 *   referral is normally recorded (2-3 Dec 2026 Google sign-ins went to the bare site URL). The proxy
 *   records it once and drops the cookie; the database still only accepts brand-new accounts (and the
 *   accounts from that break), so an older account that opens a link is not claimed. A partner visit
 *   in the same browser decides that sign-up instead, as in /auth/callback.
 * - A signed-out visit to /login?ref=<code> remembers the referrer: the referral link puts its code
 *   there so the referral survives "Open in Chrome" from Instagram, WhatsApp or Telegram, whose
 *   built-in browsers Google refuses to sign in from and whose cookies Chrome does not see.
 */

const CODE = /^[A-Za-z0-9_-]{3,64}$/;

export async function settleReferralInProxy(request: NextRequest, response: NextResponse, userId: string | null) {
  const path = request.nextUrl.pathname;
  // /auth/* records referrals itself, and the session it carries may be about to change hands
  if (path.startsWith("/auth/")) return;

  const referrer = request.cookies.get(REF_COOKIE)?.value;

  if (userId) {
    if (!referrer) return;
    if (!isUuid(referrer) || request.cookies.has(partnerCookie)) {
      response.cookies.delete(REF_COOKIE);
      return;
    }
    const { data, error } = await supabaseAdmin.rpc("attribute_referral", { p_user: userId, p_referrer: referrer });
    if (error) {
      // keep the cookie: the next request tries again
      console.error("attribute_referral (late) failed:", error.message);
      return;
    }
    response.cookies.delete(REF_COOKIE);
    // a referral recorded now gets its sign-up network like any other, for the contest checks
    if (data === true) await recordAccountSignal(userId, readSignal(request.headers, request.cookies.get(DEVICE_COOKIE)?.value));
    return;
  }

  if (path !== "/login" && path !== "/signup") return;
  const code = request.nextUrl.searchParams.get("ref");
  if (!code || !CODE.test(code) || isUuid(referrer)) return;
  const kind = request.nextUrl.searchParams.get("via") === "contest" ? "contest" : "link";
  const { data, error } = await supabaseAdmin.rpc("resolve_referral_code", { p_code: code, p_kind: kind });
  if (error) {
    console.error("resolve_referral_code (login) failed:", error.message);
    return;
  }
  if (isUuid(data)) response.cookies.set({ name: REF_COOKIE, value: data, path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 90 });
}
