import { test } from "node:test";
import assert from "node:assert/strict";
import {
  badges,
  winRate,
  health,
  factor,
  type Mark,
  type Stats,
} from "../src/lib/trader-insights";

test("headroom follows the tighter drawdown limit and hides unreliable equity", () => {
  const now = "2026-12-14T12:01:00Z";
  const account = {
    status: "active",
    daily: 10000,
    start: 10000,
    maxDaily: 0.04,
    maxLoss: 0.08,
    equity: 9800,
    resetDue: false,
    open: 1,
    updated: now,
  } as Mark;
  assert.equal(health(account, now).score, 50);
  assert.equal(health({ ...account, equity: 9200 }, now).score, 0);
  assert.equal(health({ ...account, equity: 12000 }, now).score, 100);
  assert.equal(
    health({ ...account, updated: "2026-12-14T12:00:00Z" }, now).score,
    null,
  );
  assert.equal(health({ ...account, resetDue: true }, now).score, null);
  assert.equal(health({ ...account, status: "breached" }, now).score, null);
});
test("empty and lossless records never render a fake ratio or milestone", () => {
  const empty = {
    closed_count: 0,
    active_days: 0,
    wins: 0,
    net: 0,
    profit_factor: null,
  } as Stats;
  assert.deepEqual(badges(empty), []);
  assert.equal(winRate(empty), "—");
  assert.equal(factor(empty), "—");
  const positive = { ...empty, closed_count: 20, wins: 12, net: 20 };
  assert.equal(winRate(positive), "60.0%");
  assert.equal(factor(positive), "No losses");
  assert.ok(badges(positive).includes("Positive after 20+ closes"));
});
