import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { PGlite } = createRequire(
  resolve(process.argv[2] ?? ".", "package.json"),
)("@electric-sql/pglite");
const db = new PGlite();
const run = async (s) => db.exec(s);
const one = async (s) => (await db.query(s)).rows[0].v;
const uid = "'11111111-1111-4111-8111-111111111111'",
  acct = "'22222222-2222-4222-8222-222222222222'";
try {
  await run(`
create schema private;
create role service_role bypassrls;create role anon;create role authenticated;
create table profiles(id uuid primary key);
create table accounts(id uuid primary key,user_id uuid,phase text,status text,starting_balance numeric,equity numeric,daily_start_balance numeric,max_daily_drawdown numeric,max_overall_drawdown numeric,profit_target numeric,min_trading_days int,reset_at timestamptz,last_daily_reset_at timestamptz,updated_at timestamptz);
create table positions(account_id uuid,stop_loss numeric,take_profit numeric,open_price numeric default 100,open_time timestamptz,symbol text default 'XAUUSD',direction text default 'buy');
create table trades(id uuid default gen_random_uuid(),account_id uuid,net_pnl numeric,open_time timestamptz,close_time timestamptz,is_demo boolean,symbol text default 'XAUUSD',direction text default 'buy',reason text,open_price numeric default 100,stop_loss numeric default 99,take_profit numeric default 102);
create function account_trading_days(uuid) returns integer language sql as $$select 1$$;
create function needs_daily_reset(timestamptz,timestamptz) returns boolean language sql as $$select false$$;
grant select on accounts,positions,profiles,trades to service_role;
insert into profiles values(${uid});
insert into accounts values(${acct},${uid},'challenge','active',10000,9800,10000,.04,.08,.10,3,'2025-01-01',now(),now());

`);
  await run(
    readFileSync(
      new URL(
        "../migrations/20261215021913_performance_profiles.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await run(`
insert into positions(account_id,open_time,stop_loss) values(${acct},'2025-07-04T15:00Z',99);
update positions set take_profit=102;
update positions set stop_loss=101;
insert into trades(account_id,net_pnl,open_time,close_time,is_demo) values
(${acct},20,'2025-07-04T15:00Z','2025-07-04T20:59Z',false),
(${acct},-10,'2025-07-04T08:00Z','2025-07-04T21:00Z',false),
(${acct},750,'2025-07-04T15:00Z','2025-07-04T20:00Z',true),
(${acct},1000,'2024-07-04T08:00Z','2024-07-04T20:00Z',false);
`);
  assert.equal(
    await one("select count(*)::int v from trades where planned_rr=2"),
    1,
  );
  const metrics = `select public.trader_metrics(${uid},${acct},'2025-07-01') v`;
  await run("set role authenticated");
  await assert.rejects(run(metrics), /permission denied/);
  await assert.rejects(
    run("select * from performance_links"),
    /permission denied/,
  );
  await run("set role service_role");
  assert.equal(await one(metrics.replace(uid, acct)), null);
  const r = await one(metrics);
  assert.deepEqual(
    [
      r.stats.net,
      r.stats.closed_count,
      r.stats.profit_factor,
      r.stats.avg_rr,
      r.stats.payoff,
      r.stats.expectancy,
      r.sessions[0].session,
    ],
    [10, 2, 2, 2, 2, 5, "New York"],
  );
  assert.deepEqual(
    r.calendar.map((x) => x.day),
    ["2025-07-04", "2025-07-05"],
  );
  await run(
    `insert into performance_links(account_id,user_id)values(${acct},${uid})`,
  );
  const token = await one("select token v from performance_links");
  await run("update performance_links set token=gen_random_uuid()");
  assert.equal(
    await one(
      "select count(*)::int v from performance_links where token='" +
        token +
        "'",
    ),
    0,
  );
  await run("delete from performance_links");
  assert.equal(await one("select count(*)::int v from performance_links"), 0);
  await run("reset role");
  await run(
    readFileSync(
      new URL("../rollbacks/performance_profiles.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(await one("select count(*)::int v from trades"), 4);
  console.log(
    "PASS owner isolation, exclusions, profit factor, R/R, sessions, New York calendar, link rotation and revocation",
  );
} finally {
  await db.close();
}
