import { announcementReader } from "@/lib/broadcasts-server";
import { CheckoutError, quoteOrder } from "@/lib/checkout";
import { isUuid } from "@/lib/certificates/types";
import type { CouponInfo } from "@/lib/pricing";
import { supabaseAdmin } from "@/lib/supabase";

export type CampaignCheckout = {
  id: string | null;
  programKey: string | null;
  accountSize: number | null;
  coupon: CouponInfo | null;
  error: string | null;
};

const unavailable: CampaignCheckout = {
  id: null,
  programKey: null,
  accountSize: null,
  coupon: null,
  error: "This campaign is no longer available. Check the current checkout price before paying.",
};

/** The coupon goes through the same pricing and eligibility rules as manually entered codes. */
export async function getCampaignCheckout(id: string): Promise<CampaignCheckout> {
  if (!isUuid(id)) return unavailable;
  const reader = await announcementReader();
  const { data: offer, error } = await reader.from("broadcasts")
    .select("id,coupon_id,offer_program_key,offer_account_size")
    .eq("id", id)
    .maybeSingle();
  if (error) console.error("Campaign checkout unavailable:", error.message);
  if (!offer) return unavailable;

  const campaign: CampaignCheckout = {
    id: offer.id,
    programKey: offer.offer_program_key,
    accountSize: offer.offer_account_size,
    coupon: null,
    error: null,
  };
  if (!offer.coupon_id) return campaign;

  const { data: coupon, error: couponError } = await supabaseAdmin.from("tpp_coupons")
    .select("code")
    .eq("id", offer.coupon_id)
    .maybeSingle();
  if (couponError) console.error("Campaign coupon unavailable:", couponError.message);
  if (!coupon?.code || !offer.offer_program_key || !offer.offer_account_size) {
    return { ...campaign, error: "This campaign coupon is no longer available." };
  }
  try {
    const order = await quoteOrder({
      programKey: offer.offer_program_key,
      accountSize: offer.offer_account_size,
      promoCode: coupon.code,
    });
    return { ...campaign, coupon: order.coupon };
  } catch (error) {
    if (error instanceof CheckoutError) return { ...campaign, error: error.message };
    console.error("Could not price campaign offer:", error);
    return { ...campaign, error: "Could not check this campaign coupon. Reload to try again." };
  }
}
