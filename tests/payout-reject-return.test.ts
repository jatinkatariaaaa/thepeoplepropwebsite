import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

test("a rejected payout says the money is back only when payout_credit returned it", async () => {
  // payout_credit returns true when it credits, false (no error) when the account is not active or funded.
  let reply: { status: number; body: unknown } = { status: 200, body: true };
  const calls: { p_terminal_account_id: string | null; p_amount: number }[] = [];
  const fixture = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path !== "/rest/v1/rpc/payout_credit" || req.method !== "POST") {
      res.statusCode = 404;
      return res.end();
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    calls.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    res.statusCode = reply.status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(reply.body));
  });
  fixture.listen(0, "127.0.0.1");
  await once(fixture, "listening");
  const port = (fixture.address() as AddressInfo).port;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";

  try {
    const { payoutDeclinedText, returnRejectedPayout } = await import("@/lib/payouts");

    // Active or funded account: the profit goes back and the notice says so.
    const back = await returnRejectedPayout({ account_id: "terminal", gross_profit: 313.73, amount: 250.98 });
    assert.deepEqual(back, { owed: 313.73, returned: 313.73, warning: null });
    assert.deepEqual(calls.at(-1), { p_terminal_account_id: "terminal", p_amount: 313.73 });
    assert.equal(payoutDeclinedText(undefined, back.returned), "Your payout request was declined. The amount is back in your account.");

    // Frozen or breached account: payout_credit returns false, nothing goes back, the notice doesn't claim it did.
    reply = { status: 200, body: false };
    const kept = await returnRejectedPayout({ account_id: "frozen", gross_profit: 313.73, amount: 250.98 });
    assert.equal(kept.owed, 313.73);
    assert.equal(kept.returned, 0);
    assert.match(kept.warning ?? "", /\$313\.73 profit did not go back, because the trading account is no longer active or funded/);
    assert.equal(payoutDeclinedText(undefined, kept.returned), "Your payout request was declined.");
    assert.equal(
      payoutDeclinedText("The account is linked to a second account.", kept.returned),
      "Your payout request was declined: The account is linked to a second account.",
    );

    // The database call fails: nothing goes back and the admin sees why.
    reply = { status: 500, body: { message: "connection reset", code: "XX000", details: null, hint: null } };
    const failed = await returnRejectedPayout({ account_id: "terminal", gross_profit: 95.15, amount: 76.12 });
    assert.equal(failed.returned, 0);
    assert.match(failed.warning ?? "", /\$95\.15 profit could not be returned to the trading account \(connection reset\)/);

    // Older rows have no gross_profit: the withdrawn amount is given back instead.
    reply = { status: 200, body: true };
    const older = await returnRejectedPayout({ account_id: "terminal", gross_profit: null, amount: 76.12 });
    assert.deepEqual(older, { owed: 76.12, returned: 76.12, warning: null });
    assert.equal(calls.at(-1)?.p_amount, 76.12);

    // Nothing to give back: payout_credit isn't called and there is nothing to warn about.
    const before = calls.length;
    assert.deepEqual(await returnRejectedPayout({ account_id: "terminal", gross_profit: 0, amount: 0 }), { owed: 0, returned: 0, warning: null });
    assert.equal(calls.length, before);
  } finally {
    fixture.closeAllConnections();
    fixture.close();
  }
});
