import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

test("payout eligibility and submission accept concentrated profit and retain the other checks", async () => {
  const terminal = { id: "terminal", phase: "funded", status: "funded", starting_balance: 25_000, balance: 25_100 };
  const account = {
    id: "crm", terminal_account_id: terminal.id, purchase_id: "purchase", phase_group_id: "crm",
    program_key: "1-step", profit_split: 80, trading_rules: { consistency_pct: 40 },
  };
  const user = { id: "fixture-user", email: "payout@example.test" };
  const payouts: { id: string; status: string; created_at: string }[] = [];
  let positions = 0;
  let tradeReads = 0;
  let debits = 0;
  const fixture = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const name = path.split("/").pop();
    const send = (body: unknown) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (path === "/auth/v1/user") return send(user);
    if (name === "positions") {
      res.setHeader("content-range", positions ? `0-${positions - 1}/${positions}` : "*/0");
      return res.end();
    }
    if (name === "trades") {
      tradeReads++;
      return send([{ net_pnl: 100, close_time: "2026-01-01T17:00:00Z" }]);
    }
    if (name === "payout_debit") {
      debits++;
      return send(null);
    }
    if (name === "payouts" && req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const row = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return send({ id: "new-payout", ...row });
    }
    const rows: Record<string, unknown[]> = {
      trading_accounts: [account], accounts: [terminal], payouts,
      stipend_accruals: [{ amount: 12 }], profiles: [{ kyc_status: "approved" }],
      purchases: [{ price_amount: 29, refund_status: "none", payment_status: "paid" }],
    };
    return send(rows[name ?? ""] ?? []);
  });
  fixture.listen(0, "127.0.0.1");
  await once(fixture, "listening");
  const port = (fixture.address() as AddressInfo).port;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";

  try {
    const { GET } = await import("@/app/api/payouts/eligibility/route");
    const { POST } = await import("@/app/api/payouts/route");
    const auth = { authorization: "Bearer fixture-token" };
    const eligibility = () => GET(new Request("http://localhost/api/payouts/eligibility?accountId=crm", { headers: auth }));
    const request = (amount: number) => POST(new Request("http://localhost/api/payouts", {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ accountId: "crm", amount, paymentDetails: "fixture-wallet" }),
    }));

    const check = await eligibility();
    assert.equal(check.status, 200);
    const eligible = await check.json();
    assert.deepEqual(eligible.blockers, []);
    assert.equal(eligible.consistency.limitPct, 0);
    assert.equal(eligible.consistency.ok, true);

    const submitted = await request(100);
    assert.equal(submitted.status, 200);
    const { payout } = await submitted.json();
    assert.equal(payout.status, "pending");
    assert.equal(payout.trader_share, 80);
    assert.equal(payout.amount, 121);

    assert.equal((await request(10)).status, 400);
    positions = 1;
    assert.match((await (await request(100)).json()).error, /Close all open positions/);
    positions = 0;
    terminal.phase = "challenge";
    assert.match((await (await request(100)).json()).error, /active funded account/);
    terminal.phase = "funded";
    const now = new Date().toISOString();
    payouts.push({ id: "pending", status: "pending", created_at: now });
    assert.match((await (await request(100)).json()).error, /under review/);
    payouts.splice(0, 1, ...Array.from({ length: 5 }, (_, i) => ({ id: String(i), status: "paid", created_at: now })));
    assert.match((await (await request(100)).json()).error, /next payout can be requested/);
    assert.equal(debits, 1);
    assert.equal(tradeReads, 0);
  } finally {
    fixture.closeAllConnections();
    fixture.close();
  }
});
