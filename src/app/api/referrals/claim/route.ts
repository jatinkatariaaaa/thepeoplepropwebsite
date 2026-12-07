import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { claimReferralReward, getSessionUser } from "@/lib/referrals";
import { DEVICE_COOKIE, readSignal, recordAccountSignal } from "@/lib/network-signal";

export const dynamic = "force-dynamic";

/**
 * POST /api/referrals/claim — the Claim button. Once enough sign-ups count it answers with the
 * reward checkout (200), or holds the claim for review (202); nothing is created here.
 * The claimer's own connection is recorded first, so sign-ups made from it don't count.
 */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, reason: "error", message: "Authentication required" }, { status: 401 });

  await recordAccountSignal(user.id, readSignal(request.headers, (await cookies()).get(DEVICE_COOKIE)?.value));

  const result = await claimReferralReward(user.id);
  return NextResponse.json(result, { status: result.ok ? 200 : result.reason === "error" ? 500 : result.reason === "held" ? 202 : 400 });
}
