import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { jsonError } from "@/lib/api-auth";
import {
  DEVICE_COOKIE, DEVICE_COOKIE_OPTIONS, isDeviceId, newDeviceId, readSignal, recordAccountSignal,
} from "@/lib/network-signal";
import { activePartnerLink, partnerCookie, readVisit } from "@/lib/partner-referral";
import { forgetReferralCookies, settleReferralCookie } from "@/lib/referrals";
import { supabaseAdmin } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const isLocalOrigin = !process.env.VERCEL && origin === `http://${host}`;
  if (origin && origin !== `https://${host}` && !isLocalOrigin) {
    return jsonError("Invalid signup request.", 403);
  }

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonError("Enter a valid email address.");
  }
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    return jsonError("Use at least 8 characters and at most 72 bytes for your password.");
  }
  if (body?.terms !== true) return jsonError("Agree to the Terms of Service and Risk Disclosure.");

  const cookieStore = await cookies();
  const storedDevice = cookieStore.get(DEVICE_COOKIE)?.value;
  const device = isDeviceId(storedDevice) ? storedDevice : newDeviceId();
  const signal = readSignal(request.headers, device);
  if (!signal.net && process.env.VERCEL) return jsonError("Could not verify your connection. Please try again.", 503);

  const bucket = createHash("sha256").update(signal.net ?? "local").digest("hex");
  const { data: admitted, error: limitError } = await supabaseAdmin.rpc("allow_email_signup", { p_bucket: bucket });
  if (limitError) {
    console.error("Email signup rate check failed:", limitError.code);
    return jsonError("Signup is temporarily unavailable. Please try again.", 503);
  }
  if (!admitted) return jsonError("Too many signup attempts. Please try again in a few minutes.", 429);

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { tpp_email_signup_unverified: true },
  });

  if (error || !data.user) {
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      return jsonError("An account already uses this email. Sign in or reset your password.", 409);
    }
    if (error?.code === "weak_password" || error?.code === "validation_failed") return jsonError(error.message);
    console.error("Email signup failed:", error?.code ?? error?.status);
    return jsonError("Could not create your account. Please try again.", 503);
  }

  if (!isDeviceId(storedDevice)) cookieStore.set(DEVICE_COOKIE, device, DEVICE_COOKIE_OPTIONS);
  let finishPartnerReferral = false;
  try {
    const visit = readVisit(cookieStore.get(partnerCookie)?.value);
    if (visit && await activePartnerLink(visit.code)) {
      forgetReferralCookies(cookieStore);
      finishPartnerReferral = true;
    } else {
      await settleReferralCookie(data.user.id, cookieStore);
    }
  } catch (error) {
    console.error("Email signup referral recording failed:", error);
  }
  await recordAccountSignal(data.user.id, signal);

  return Response.json({ finishPartnerReferral }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
