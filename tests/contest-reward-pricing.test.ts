import assert from "node:assert/strict";
import { test } from "node:test";
import { programs } from "@/data/programs";
import { PERKS } from "@/data/catalogue";
import { buildQuote } from "@/lib/pricing";

// The referral contest reward (startFeeWaived): checkout charges nothing today. On Access the
// start fee is waived and the full listed fee is due after passing; on programs paid upfront the
// challenge fee itself is waived. Anything else still due today makes checkout refuse the order.

const access = programs.find((p) => p.key === "access")!;
const threeStep = programs.find((p) => p.key === "3-step")!;
const upfront = PERKS.accessUpfront;

test("Access reward: nothing today and the full listed fee after passing, at every size", () => {
  for (const [balance, fee] of Object.entries(access.fees)) {
    const size = Number(balance);
    const args = { programKey: "access" as const, size, base: fee!, addOnKeys: [], payAfterPass: true, upfrontFee: upfront };
    const reward = buildQuote({ ...args, startFeeWaived: true });
    const bought = buildQuote(args);

    assert.equal(reward.dueToday, 0, `due today on ${size}`);
    assert.equal(reward.waived, upfront);
    assert.equal(reward.dueAfterPass, fee);
    // checkout stores dueAfterPass - dueToday as the activation fee: the whole listed fee
    assert.equal(reward.dueAfterPass - reward.dueToday, fee);

    // a bought Access account is unchanged: the start fee today, the rest after passing
    assert.equal(bought.waived, 0);
    assert.equal(bought.dueToday, upfront);
    assert.equal(bought.dueAfterPass - bought.dueToday, fee! - upfront);
  }
});

test("$100K Access reward: $0 today, $779 after passing, reset included", () => {
  const quote = buildQuote({ programKey: "access", size: 100_000, base: 779, addOnKeys: [], payAfterPass: true, upfrontFee: upfront, startFeeWaived: true });
  assert.equal(quote.dueToday, 0);
  assert.equal(quote.dueAfterPass, 779);
  assert.deepEqual(quote.addOnKeys, ["free-retry-included"]);
});

test("Access reward: paid extras join the fee after passing, but the paid $5K reset is due today", () => {
  const extras = buildQuote({ programKey: "access", size: 100_000, base: 779, addOnKeys: ["split-100"], payAfterPass: true, upfrontFee: upfront, startFeeWaived: true });
  assert.equal(extras.dueToday, 0);
  assert.equal(extras.dueAfterPass, 934.8);

  const reset = buildQuote({ programKey: "access", size: 5_000, base: 69, addOnKeys: ["free-retry"], payAfterPass: true, upfrontFee: upfront, startFeeWaived: true });
  assert.ok(reset.dueToday > 0, "checkout refuses a reward order with something to pay today");
});

test("reward on a program paid upfront waives the challenge fee, not paid extras", () => {
  const fee = threeStep.fees[10_000]!;
  const free = buildQuote({ programKey: "3-step", size: 10_000, base: fee, addOnKeys: [], startFeeWaived: true });
  assert.equal(free.dueToday, 0);
  assert.equal(free.waived, fee);
  assert.equal(free.dueAfterPass, 0);

  const extra = buildQuote({ programKey: "3-step", size: 10_000, base: fee, addOnKeys: ["split-100"], startFeeWaived: true });
  assert.ok(extra.dueToday > 0);
});

test("without the reward flag, quotes are unchanged", () => {
  for (const program of programs) {
    for (const [balance, fee] of Object.entries(program.fees)) {
      const args = { programKey: program.key, size: Number(balance), base: fee!, addOnKeys: ["split-100"], payAfterPass: program.key === "access", upfrontFee: upfront };
      const plain = buildQuote(args);
      assert.deepEqual(buildQuote({ ...args, startFeeWaived: false }), plain);
      assert.equal(plain.waived, 0);
    }
  }
});
