import { after, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase";
import { getSessionUser } from "@/lib/api-auth";
import { isUuid } from "@/lib/certificates/types";
import { CheckoutError, createInvoice, newOrderId, quoteOrder, redeemCoupon, siteUrl } from "@/lib/checkout";
import { provisionNextPhase, provisionTradingAccountForPurchase } from "@/lib/account-provisioning";
import { getReferralTerms, redeemReferralReward, REWARD_REFUSAL } from "@/lib/referrals";
import { DEVICE_COOKIE, readSignal, recordAccountSignal } from "@/lib/network-signal";

/**
 * Checkout. The browser sends what the trader chose; the amount is always
 * worked out here from Supabase. Three kinds of order:
 *   - a new account (default)
 *   - { kind: "activation", accountId }: the fee for a passed Access account
 *   - { reward: "contest" }: the referral contest's free account
 */
export async function POST(request: Request) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });

    const body = await request.json();
    if (body.kind === "activation") return await activation(user, body);
    if (body.reward === "contest") return await contestReward(request, user, body);

    const { quote, program, platformName } = await quoteOrder({
      programKey: String(body.programKey || ""),
      accountSize: Number(body.accountSize),
      addOns: Array.isArray(body.addOns) ? body.addOns : [],
      platform: body.platform ?? null,
      promoCode: body.promoCode ?? null,
    });

    const orderId = newOrderId();
    const { data: purchase, error: purchaseError } = await supabaseAdmin
      .from("purchases")
      .insert({
        user_id: user.id,
        order_id: orderId,
        full_name: String(body.fullName || "").trim().slice(0, 160) || user.email || "Trader",
        email: user.email,
        country: String(body.country || "").slice(0, 80) || null,
        address: String(body.address || "").slice(0, 300) || null,
        program_key: quote.programKey,
        account_size: quote.size,
        price_amount: quote.dueToday,
        base_fee: quote.base,
        discount_amount: quote.discount,
        activation_fee: quote.dueAfterPass > 0 ? Math.max(0, quote.dueAfterPass - quote.dueToday) : null,
        addons: quote.addOnKeys,
        platform: platformName,
        kind: "challenge",
        payment_status: "pending",
        payment_method: "crypto",
        promo_code: quote.couponCode,
      })
      .select()
      .single();
    if (purchaseError) throw purchaseError;

    const campaignId: unknown = body.campaignId;
    if (quote.dueToday > 0 && typeof campaignId === "string" && isUuid(campaignId)) {
      // Attribution is optional metadata. The database validates the click and purchase together.
      after(async () => {
        try {
          const { error } = await supabaseAdmin.rpc("record_broadcast_purchase_attribution", {
            p_broadcast_id: campaignId,
            p_user_id: user.id,
            p_purchase_id: purchase.id,
          });
          if (error) console.error("Broadcast purchase attribution failed:", error.message);
        } catch (error) {
          console.error("Broadcast purchase attribution failed:", error);
        }
      });
    }

    // Fully discounted orders have nothing to pay: issue the account now.
    if (quote.dueToday <= 0) {
      const { error: paymentError } = await supabaseAdmin.from("purchases").update({ payment_status: "paid", paid_at: new Date().toISOString() }).eq("id", purchase.id);
      if (paymentError) throw paymentError;
      const provisioning = await provisionTradingAccountForPurchase({ ...purchase, user_id: user.id, email: user.email });
      await redeemCoupon(quote.couponCode);
      return NextResponse.json({ success: true, orderId, account: provisioning.account, invoice_url: `${siteUrl()}/dashboard?success=true`, message: "Your account is ready." });
    }

    const invoiceUrl = await createInvoice({
      amount: quote.dueToday,
      orderId,
      description: `${program.short_label || quote.programKey} $${quote.size.toLocaleString("en-US")} account`,
      email: user.email,
    });
    await supabaseAdmin.from("purchases").update({ invoice_url: invoiceUrl }).eq("id", purchase.id);
    return NextResponse.json({ success: true, orderId, invoice_url: invoiceUrl, amount: quote.dueToday, message: "Invoice created. Redirecting to payment." });
  } catch (err) {
    if (err instanceof CheckoutError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Checkout error:", err);
    return NextResponse.json({ error: (err as Error).message || "Checkout failed." }, { status: 500 });
  }
}

type RewardBody = { accountSize?: unknown; addOns?: unknown; platform?: unknown; fullName?: unknown; country?: unknown; address?: unknown };

/**
 * The referral contest's free account: the reward program at the size the trader picks, nothing to
 * pay today and no promo code. On Access the start fee is waived and the account fee is due after
 * passing, as on any Access account. The database decides whether this trader may take it and
 * records it once per person, in the same transaction as the $0 order.
 */
async function contestReward(request: Request, user: { id: string; email?: string }, body: RewardBody) {
  const terms = await getReferralTerms();
  const { quote, platformName } = await quoteOrder({
    programKey: terms.program,
    accountSize: Number(body.accountSize),
    addOns: Array.isArray(body.addOns) ? body.addOns.map(String) : [],
    platform: typeof body.platform === "string" ? body.platform : null,
    startFeeWaived: true,
  });
  if (quote.dueToday > 0) throw new CheckoutError("The free account can't include anything paid today. Remove the paid extras to continue.");

  // as on the Claim button: note this connection first, so sign-ups made from it don't count
  await recordAccountSignal(user.id, readSignal(request.headers, (await cookies()).get(DEVICE_COOKIE)?.value));

  const redeemed = await redeemReferralReward(user.id, {
    size: quote.size,
    addOns: quote.addOnKeys,
    activationFee: quote.dueAfterPass > 0 ? quote.dueAfterPass : null,
    platform: platformName,
    fullName: String(body.fullName || "").trim().slice(0, 160) || user.email || "Trader",
    country: String(body.country || "").slice(0, 80) || null,
    address: String(body.address || "").slice(0, 300) || null,
  });
  if (!redeemed.ok) throw new CheckoutError(REWARD_REFUSAL[redeemed.reason], redeemed.reason === "error" ? 500 : redeemed.reason === "size" ? 400 : 403);

  // The order is taken. If the platform can't create the account now, the next dashboard visit does.
  const provisioning = await provisionTradingAccountForPurchase({
    id: redeemed.purchaseId,
    user_id: user.id,
    email: user.email ?? null,
    program_key: quote.programKey,
    account_size: quote.size,
    addons: quote.addOnKeys,
  }).catch((err) => {
    console.error("Contest reward account could not be created yet:", err);
    return null;
  });
  return NextResponse.json({
    success: true,
    orderId: redeemed.orderId,
    account: provisioning?.account ?? null,
    invoice_url: `${siteUrl()}/dashboard/contest`,
    message: provisioning?.account ? "Your free account is ready." : "Your free account is reserved and being set up.",
  });
}

/** Access: the trader has passed and now pays the account fee to receive the funded account. */
async function activation(user: { id: string; email?: string }, body: { accountId?: string }) {
  const { data: account } = await supabaseAdmin.from("trading_accounts").select("*").eq("id", String(body.accountId || "")).eq("user_id", user.id).maybeSingle();
  if (!account) throw new CheckoutError("Account not found.", 404);
  if (account.status !== "passed" || !(Number(account.activation_fee) > 0)) throw new CheckoutError("This account has no activation fee to pay.");
  if (account.activation_due_at && new Date(account.activation_due_at).getTime() < Date.now()) {
    throw new CheckoutError("The activation window for this account has closed. Contact support to have it reopened.");
  }

  const { data: next } = await supabaseAdmin.from("trading_accounts").select("id").eq("previous_account_id", account.id).maybeSingle();
  if (next) throw new CheckoutError("This account is already activated.");

  const fee = Number(account.activation_fee);
  const { data: open } = await supabaseAdmin
    .from("purchases")
    .select("*")
    .eq("kind", "activation")
    .eq("related_account_id", account.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (open?.payment_status === "paid") {
    const result = await provisionNextPhase(account, { activationPaid: true });
    return NextResponse.json({ success: true, account: result.account, invoice_url: `${siteUrl()}/dashboard?success=true` });
  }
  if (open?.invoice_url && open.payment_status === "pending" && Number(open.price_amount) === fee) {
    return NextResponse.json({ success: true, orderId: open.order_id, invoice_url: open.invoice_url, amount: fee });
  }

  const orderId = newOrderId("ACT");
  const { data: purchase, error } = await supabaseAdmin
    .from("purchases")
    .insert({
      user_id: user.id,
      order_id: orderId,
      full_name: user.email || "Trader",
      email: user.email,
      program_key: account.program_key,
      account_size: account.starting_balance,
      price_amount: fee,
      kind: "activation",
      related_account_id: account.id,
      payment_status: "pending",
      payment_method: "crypto",
    })
    .select()
    .single();
  if (error) throw error;

  const invoiceUrl = await createInvoice({ amount: fee, orderId, description: `Access $${Number(account.starting_balance).toLocaleString("en-US")} funded account fee`, email: user.email });
  await supabaseAdmin.from("purchases").update({ invoice_url: invoiceUrl }).eq("id", purchase.id);
  return NextResponse.json({ success: true, orderId, invoice_url: invoiceUrl, amount: fee });
}
