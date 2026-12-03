import assert from "node:assert/strict";
import { test } from "node:test";
import { programs } from "@/data/programs";
import { buildQuote, type CouponInfo } from "@/lib/pricing";

const coupon = (discountPct: number): CouponInfo => ({
  code: "RESET-TEST",
  discountPct,
  freeEvaluation: discountPct === 100,
  grantsAddons: ["free-retry", "split-100"],
  eligibility: { programKey: null, accounts: null },
});

test("each program includes one zero-cost reset at all offered sizes above $5K", () => {
  for (const program of programs) {
    for (const [balance, base] of Object.entries(program.fees)) {
      if (Number(balance) === 5_000) continue;
      const args = { programKey: program.key, size: Number(balance), base };
      const quote = buildQuote({ ...args, addOnKeys: [] });
      const withCoupon = buildQuote({ ...args, addOnKeys: ["free-retry", "free-retry"], coupon: coupon(50) });
      assert.deepEqual(quote.addOnKeys, ["free-retry-included"]);
      assert.equal(quote.total, base);
      const resets = withCoupon.addOns.filter((line) => line.key === "free-retry");
      assert.deepEqual(resets.map(({ amount, free }) => [amount, free]), [[0, true]]);
      assert.equal(withCoupon.addOnKeys.filter((key) => key === "free-retry-included").length, 1);
    }
  }
});

test("$5K always requires an explicit, paid reset selection", () => {
  for (const program of programs) {
    const args = { programKey: program.key, size: 5_000, base: 100, coupon: coupon(50) };
    const unselected = buildQuote({ ...args, addOnKeys: ["free-retry-included"] });
    assert.deepEqual(unselected.addOnKeys, ["split-100"]);
    assert.equal(unselected.total, 50);

    const selected = buildQuote({ ...args, addOnKeys: ["free-retry"] });
    assert.deepEqual(selected.addOnKeys, ["split-100", "free-retry"]);
    assert.equal(selected.total, 70);
    assert.equal(selected.addOns.find((line) => line.key === "free-retry")?.amount, 20);
  }
});

test("a full evaluation coupon still charges for a $5K reset if selected", () => {
  const args = { programKey: "1-step", size: 5_000, base: 59, platformExtraPct: 10, coupon: coupon(100) } as const;
  const withReset = buildQuote({ ...args, addOnKeys: ["free-retry", "no-min-days"] });
  assert.equal(withReset.dueToday, 11.8);
  assert.equal(buildQuote({ ...args, addOnKeys: ["no-min-days"] }).dueToday, 0);
});

test("Access collects the $5K reset charge upfront before it can be used", () => {
  const args = { programKey: "access", size: 5_000, base: 69, payAfterPass: true, upfrontFee: 5, addOnKeys: ["free-retry"] } as const;
  const first = buildQuote({ ...args, addOnKeys: [...args.addOnKeys] });
  assert.equal(first.dueToday, 18.8);
  assert.equal(Math.round((first.dueAfterPass - first.dueToday) * 100), 6400);
  const freeEvaluation = buildQuote({ ...args, addOnKeys: [...args.addOnKeys], coupon: coupon(100) });
  assert.equal(freeEvaluation.dueToday, 13.8);
  assert.equal(freeEvaluation.dueAfterPass, 13.8);
});
