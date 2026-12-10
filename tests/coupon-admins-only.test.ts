import assert from "node:assert/strict";
import { test } from "node:test";
import { CheckoutError, quoteOrder } from "@/lib/checkout";
import { supabaseAdmin } from "@/lib/supabase";

// The owner's own codes (tpp_coupons.admins_only, e.g. FREE4ALL): checkout accepts them only for an account
// with admin access (admin_roles, or profiles.is_admin), against a stand-in for Supabase.

type Row = Record<string, unknown>;
const coupon = (code: string, discountPct: number, adminsOnly: boolean): Row => ({
  code, discount_pct: discountPct, is_active: true, max_uses: null, current_uses: 0, expires_at: null,
  admins_only: adminsOnly, user_id: null, source: null, bonus_account: false,
});
const tables: Record<string, Row[]> = {
  tpp_programs: [{ key: "1-step", is_active: true, pay_after_pass: false, upfront_fee: null }],
  tpp_program_fees: [{ program_key: "1-step", account_size: 25_000, fee: 199 }],
  tpp_platforms: [{ name: "TPP Terminal", extra_fee_pct: 0, is_active: true }],
  tpp_coupons: [coupon("FREE4ALL", 100, true), coupon("FIRSTTPP", 50, false)],
  admin_roles: [{ user_id: "owner", role: "super_admin" }],
  profiles: [{ id: "owner", is_admin: true }, { id: "old-admin", is_admin: true }, { id: "trader", is_admin: false }],
};
(supabaseAdmin as unknown as { from: unknown }).from = (table: string) => {
  const filters: [string, unknown][] = [];
  const rows = () => (tables[table] ?? []).filter((row) => filters.every(([col, val]) => row[col] === val));
  const query = {
    select: () => query,
    eq: (col: string, val: unknown) => (filters.push([col, val]), query),
    order: () => query,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (done: (value: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows(), error: null }).then(done),
  };
  return query;
};

const order = (promoCode: string, userId: string | null) =>
  quoteOrder({ programKey: "1-step", accountSize: 25_000, promoCode, userId, platform: "TPP Terminal" });
const refused = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return null;
  } catch (err) {
    return err instanceof CheckoutError ? err.message : String(err);
  }
};

test("an admins-only code works for an admin account", async () => {
  assert.equal((await order("free4all", "owner")).quote.dueToday, 0);
  assert.equal((await order("FREE4ALL", "old-admin")).quote.dueToday, 0, "profiles.is_admin counts as admin");
});

test("an admins-only code reads as unknown for traders and when signed out", async () => {
  assert.equal(await refused(order("FREE4ALL", "trader")), "That promo code is not valid.");
  assert.equal(await refused(order("FREE4ALL", "someone-new")), "That promo code is not valid.");
  assert.equal(await refused(order("FREE4ALL", null)), "That promo code is not valid.");
});

test("ordinary codes still work for everyone", async () => {
  assert.equal((await order("FIRSTTPP", "trader")).quote.dueToday, 99.5);
  assert.equal((await order("FIRSTTPP", null)).quote.dueToday, 99.5);
});
