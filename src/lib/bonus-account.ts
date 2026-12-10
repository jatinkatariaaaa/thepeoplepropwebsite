import { supabaseAdmin } from "@/lib/supabase";
import { provisionTradingAccountForPurchase, type PurchaseForProvisioning } from "@/lib/account-provisioning";

/**
 * Buy one, get one. Once an order paid with a buy-one-get-one code is settled, the database creates the
 * free account's order (price 0, so no commission; no add-ons, so no reset) exactly once, and the account
 * is issued here. Safe to call again for the same order. Returns the free account, or null when the
 * order earns none.
 */
export async function grantBonusAccount(purchase: { id: string; kind?: string | null; promo_code?: string | null }) {
  if (purchase.kind !== "challenge" || !purchase.promo_code) return null;

  const { data: coupon } = await supabaseAdmin.from("tpp_coupons").select("bonus_account").eq("code", purchase.promo_code).maybeSingle();
  if (coupon?.bonus_account !== true) return null;

  const { data: bonus, error } = await supabaseAdmin.rpc("grant_bonus_account", { p_purchase_id: purchase.id });
  if (error) throw error;
  if (!bonus || typeof bonus !== "object") return null;
  return (await provisionTradingAccountForPurchase(bonus as PurchaseForProvisioning)).account;
}
