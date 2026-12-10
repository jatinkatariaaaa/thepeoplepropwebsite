import assert from "node:assert/strict";
import { test } from "node:test";
import { programs } from "@/data/programs";
import { buildQuote, type CouponInfo } from "@/lib/pricing";
import { CheckoutError, orderAddOnInput, quoteOrder, sameOrder, type StoredOrder } from "@/lib/checkout";
import { supabaseAdmin } from "@/lib/supabase";

// Checkout recovery: the personal code (a discount) and the buy-one-get-one code (a free second
// account that takes the place of the account reset), and matching a saved unpaid order to a quote.

const bogo = (code = "TPPBOGO-ABC123"): CouponInfo => ({
  code,
  discountPct: 0,
  freeEvaluation: false,
  grantsAddons: [],
  eligibility: { programKey: null, accounts: null },
  bonusAccount: true,
});

const personal = (discountPct: number): CouponInfo => ({
  code: `TPP${discountPct}-ABC123`,
  discountPct,
  freeEvaluation: false,
  grantsAddons: [],
  eligibility: { programKey: null, accounts: null },
});

test("buy one, get one: full price, a second account free, and no reset at any size", () => {
  for (const key of ["1-step", "2-step", "3-step"] as const) {
    const program = programs.find((p) => p.key === key)!;
    for (const [balance, base] of Object.entries(program.fees)) {
      const size = Number(balance);
      const quote = buildQuote({ programKey: key, size, base: base!, addOnKeys: ["free-retry", "free-retry-included"], coupon: bogo() });
      assert.equal(quote.bonusAccount, true, `${key} ${size}`);
      assert.equal(quote.discount, 0);
      assert.equal(quote.dueToday, base, `pays the listed fee on ${key} ${size}`);
      assert.ok(!quote.addOnKeys.some((k) => k === "free-retry" || k === "free-retry-included"), `no reset on ${key} ${size}`);
      assert.equal(quote.couponCode, "TPPBOGO-ABC123");
    }
  }
});

test("buy one, get one keeps other paid add-ons at their price", () => {
  const program = programs.find((p) => p.key === "2-step")!;
  const base = program.fees[25_000]!;
  const plain = buildQuote({ programKey: "2-step", size: 25_000, base, addOnKeys: ["split-100"] });
  const offer = buildQuote({ programKey: "2-step", size: 25_000, base, addOnKeys: ["split-100"], coupon: bogo() });
  const split = (q: typeof plain) => q.addOns.find((line) => line.key === "split-100")?.amount;
  assert.equal(split(offer), split(plain));
  assert.equal(offer.dueToday, plain.dueToday);
  assert.deepEqual(offer.addOnKeys, plain.addOnKeys.filter((k) => k !== "free-retry-included"));
});

test("a personal code is a normal discount: the reset stays included", () => {
  const program = programs.find((p) => p.key === "1-step")!;
  const base = program.fees[25_000]!;
  const quote = buildQuote({ programKey: "1-step", size: 25_000, base, addOnKeys: [], coupon: personal(50) });
  assert.equal(quote.bonusAccount, false);
  assert.equal(quote.discount, Math.round(base * 50) / 100);
  assert.equal(quote.dueToday, base - quote.discount);
  assert.deepEqual(quote.addOnKeys, ["free-retry-included"]);
});

test("orderAddOnInput drops the included reset and ignores bad values", () => {
  assert.deepEqual(orderAddOnInput(["free-retry-included", "split-100"]), ["split-100"]);
  assert.deepEqual(orderAddOnInput(["free-retry"]), ["free-retry"]);
  assert.deepEqual(orderAddOnInput(null), []);
  assert.deepEqual(orderAddOnInput("split-100"), []);
});

test("sameOrder matches a saved order only at the same program, size, price, code, platform and add-ons", () => {
  const program = programs.find((p) => p.key === "1-step")!;
  const base = program.fees[25_000]!;
  const quote = buildQuote({ programKey: "1-step", size: 25_000, base, addOnKeys: [] });
  const saved: StoredOrder = {
    order_id: "ORD-TEST000001",
    program_key: "1-step",
    account_size: "25000",
    price_amount: String(quote.dueToday),
    promo_code: null,
    platform: "MT5",
    addons: [...quote.addOnKeys],
    created_at: new Date().toISOString(),
  };

  assert.equal(sameOrder(saved, quote, "MT5"), true);
  // the saved add-ons can be in any order
  const withSplit = buildQuote({ programKey: "1-step", size: 25_000, base, addOnKeys: ["split-100"] });
  assert.equal(sameOrder({ ...saved, price_amount: withSplit.dueToday, addons: [...withSplit.addOnKeys].reverse() }, withSplit, "MT5"), true);

  assert.equal(sameOrder(saved, quote, "cTrader"), false, "another platform");
  assert.equal(sameOrder({ ...saved, price_amount: quote.dueToday + 1 }, quote, "MT5"), false, "price changed");
  assert.equal(sameOrder({ ...saved, account_size: 50_000 }, quote, "MT5"), false, "another size");
  assert.equal(sameOrder({ ...saved, program_key: "2-step" }, quote, "MT5"), false, "another program");
  assert.equal(sameOrder({ ...saved, promo_code: "TPP50-ABC123" }, quote, "MT5"), false, "a code the quote doesn't have");
  assert.equal(sameOrder({ ...saved, addons: [] }, quote, "MT5"), false, "add-ons differ");

  const discounted = buildQuote({ programKey: "1-step", size: 25_000, base, addOnKeys: [], coupon: personal(50) });
  assert.equal(sameOrder({ ...saved, promo_code: "TPP50-ABC123", price_amount: discounted.dueToday }, discounted, "MT5"), true);
});

// ---------- TPP50 / TPPBOGO at checkout, against a stand-in for Supabase ----------

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  tpp_programs: [{ key: "1-step", is_active: true, pay_after_pass: false, upfront_fee: null }],
  tpp_program_fees: [{ program_key: "1-step", account_size: 25_000, fee: 199 }],
  tpp_platforms: [{ name: "TPP Terminal", extra_fee_pct: 0, is_active: true }],
  tpp_coupons: [
    { code: "TPP50", discount_pct: 50, is_active: true, max_uses: null, current_uses: 3, expires_at: null, source: "checkout_recovery", bonus_account: false, user_id: null },
    { code: "TPPBOGO", discount_pct: 0, is_active: true, max_uses: null, current_uses: 0, expires_at: null, source: "checkout_recovery", bonus_account: true, user_id: null },
    { code: "FIRSTTPP", discount_pct: 50, is_active: true, max_uses: null, current_uses: 5, expires_at: null, source: null, bonus_account: false, user_id: null },
  ],
};
const rpcCalls: Row[] = [];
const db = supabaseAdmin as unknown as { from: unknown; rpc: unknown };
db.from = (table: string) => {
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
// the database's answer: trader "sent" was sent TPP50 for 1-Step, and TPPBOGO for 1-Step $25K
db.rpc = async (fn: string, args: Row) => {
  rpcCalls.push({ fn, ...args });
  const ok = fn === "checkout_recovery_code_ok" && args.p_user_id === "sent" && args.p_program_key === "1-step"
    && (args.p_code === "TPP50" || (args.p_code === "TPPBOGO" && args.p_account_size === 25_000));
  return { data: ok, error: null };
};

const order = (promoCode: string, userId: string | null, accountSize = 25_000) =>
  quoteOrder({ programKey: "1-step", accountSize, promoCode, userId, platform: "TPP Terminal" });
const refused = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return null;
  } catch (err) {
    return err instanceof CheckoutError ? err.message : String(err);
  }
};

test("TPP50 works for a trader it was sent to: 50% off, reset still included", async () => {
  const { quote } = await order("tpp50", "sent");
  assert.equal(quote.couponCode, "TPP50");
  assert.equal(quote.dueToday, 99.5);
  assert.deepEqual(quote.addOnKeys, ["free-retry-included"]);
  assert.deepEqual(rpcCalls.at(-1), { fn: "checkout_recovery_code_ok", p_user_id: "sent", p_code: "TPP50", p_program_key: "1-step", p_account_size: 25_000 });
});

test("TPP50 and TPPBOGO are refused for anyone they weren't sent to, or when signed out", async () => {
  const message = "That promo code is not valid for this account.";
  assert.equal(await refused(order("TPP50", "someone-else")), message);
  assert.equal(await refused(order("TPPBOGO", "someone-else")), message);
  const calls = rpcCalls.length;
  assert.equal(await refused(order("TPP50", null)), message);
  assert.equal(rpcCalls.length, calls, "signed out: the database isn't even asked");
});

test("TPPBOGO works on the account in the offer: full price, a second account, no reset", async () => {
  const { quote } = await order("TPPBOGO", "sent");
  assert.equal(quote.bonusAccount, true);
  assert.equal(quote.dueToday, 199);
  assert.deepEqual(quote.addOnKeys, []);
});

test("an ordinary code doesn't ask about checkout recovery", async () => {
  const calls = rpcCalls.length;
  const { quote } = await order("FIRSTTPP", null);
  assert.equal(quote.dueToday, 99.5);
  assert.equal(rpcCalls.length, calls);
});
