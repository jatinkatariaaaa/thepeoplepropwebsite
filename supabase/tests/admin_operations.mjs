// Isolated PostgreSQL smoke test. Supply a terminal repo path and a local @electric-sql/pglite installation.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { PGlite } = createRequire(resolve(process.argv[3] ?? ".", "package.json"))("@electric-sql/pglite");
const db = new PGlite();
const raw = async (sql) => db.exec(sql);
const one = async (sql) => (await db.query(sql)).rows[0].value;
const actor = "'11111111-1111-4111-8111-111111111111'";
const acct = "'22222222-2222-4222-8222-222222222222'";
const order = "'33333333-3333-4333-8333-333333333333'";
const id = "'44444444-4444-4444-8444-444444444444'";
const fill = "select public.fill_order(" + order + ",2000,100,2::smallint,100,4)";
const source = readFileSync(
  resolve(process.argv[2], "supabase/migrations/0005_risk_engine_atomic.sql"),
  "utf8",
);
const migration = readFileSync(
  new URL("../migrations/20261215014226_admin_operations.sql", import.meta.url),
  "utf8",
);
const bootstrap = `
create role authenticated;create role anon;create role service_role bypassrls;
create schema private;create schema auth;
grant usage on schema private to authenticated;
create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
set test.actor=${actor};
create table profiles(id uuid primary key,email text,display_name text,created_at timestamptz default now());
create table admin_roles(user_id uuid,role text);
create table customer_case_notes(id uuid,customer_id uuid,author_id uuid,team text,completed_by uuid,completed_at timestamptz,due_on date);
create table audit_logs(id uuid default gen_random_uuid(),admin_id uuid,admin_email text,action text,entity_type text,entity_id text,old_value jsonb,new_value jsonb,ip_address text,user_agent text,created_at timestamptz default now());
create table payment_activity_logs(like audit_logs including defaults);
insert into payment_activity_logs(action,new_value) values('kyc_review','{"status":"approved","secret":"omitted"}');
create table broadcasts(id uuid primary key default gen_random_uuid(),title text,body text,created_by uuid,status text,published_at timestamptz,starts_at timestamptz,expires_at timestamptz,audience text,pinned boolean,show_banner boolean,show_popup boolean,updated_at timestamptz,revision int default 1);
create table accounts(id uuid primary key,user_id uuid,business_account_id uuid,label text,status text,phase text,equity numeric,balance numeric,updated_at timestamptz default now());
create table trading_accounts(id uuid,user_id uuid,account_number text);
create table positions(id uuid default gen_random_uuid(),account_id uuid,symbol text,direction text,volume numeric,open_price numeric,contract_size numeric,digits smallint,stop_loss numeric,take_profit numeric,commission numeric,margin numeric,open_time timestamptz default now());
create table orders(id uuid primary key,account_id uuid,symbol text,direction text,kind text,volume numeric,status text,trigger_price numeric,stop_loss numeric,take_profit numeric,filled_at timestamptz,cancelled_at timestamptz,created_at timestamptz default now());
create table prices(symbol text,updated_at timestamptz);
create table purchases(id uuid,user_id uuid,price_amount numeric,payment_status text,payment_method text,refund_status text,refund_reason text,refund_amount numeric,paid_at timestamptz,created_at timestamptz default now(),program_key text default 'standard');
create table payouts(status text,amount numeric,processed_at timestamptz,created_at timestamptz default now());
create table affiliate_earnings(amount numeric,partner_sale_id uuid,purchase_id uuid,status text);
grant all on all tables in schema public to service_role;
insert into profiles(id,email) values(${actor},'ops@example.invalid'),(${acct},'other@example.invalid');
insert into admin_roles values(${actor},'super_admin'),(${acct},'support');
insert into accounts(id,user_id,status,equity,balance) values(${acct},${actor},'active',10100,10000);
insert into orders(id,account_id,symbol,direction,kind,volume,status,trigger_price) values(${order},${acct},'XAUUSD','buy','limit',1,'working',2000);
insert into purchases(id,user_id,price_amount,payment_status,payment_method,refund_status,refund_reason,refund_amount)
values(${order},${actor},100,'paid','crypto','refunded','Refunded with first payout',10),
(gen_random_uuid(),${acct},0,'paid','referral_reward',null,null,0),(gen_random_uuid(),${acct},900,'test','crypto',null,null,0);
insert into payouts(status,amount) values('paid',40),('pending',100);
insert into affiliate_earnings values(10,${order},null,'pending'),(15,null,${order},'reversed');
`;
try {
  await raw(
    bootstrap +
      source.match(/create or replace function public\.fill_order[\s\S]+?\$\$;/i)[0] +
      "revoke all on function public.fill_order from public;",
  );
  await raw("begin;" + migration + "commit;");
  await raw("set role authenticated");
  await assert.rejects(raw("select ops_traders()"), /permission denied/);
  await assert.rejects(raw("select ops_business(7)"), /permission denied/);
  await assert.rejects(raw("select * from ops_presence"), /permission denied/);
  await assert.rejects(raw(`select ops_change(${actor},${id},'cancel')`), /permission denied/);
  await assert.rejects(
    raw(`select ops_terminal(${order})`),
    /insufficient_privilege|insufficient privilege/i,
  );
  await raw(`select ops_terminal(${acct});set role service_role`);
  await assert.rejects(raw(fill), /permission denied/);
  await assert.rejects(
    raw(`select ops_change(${acct},${id},'cancel')`),
    /insufficient_privilege|insufficient privilege/i,
  );
  await raw(
    `select ops_change(${actor},${id},'record_cost','Hosting',p_amount=>5,p_date=>(now() at time zone 'Asia/Kolkata')::date)`,
  );
  const b = await one("select ops_business(7) value");
  assert.deepEqual(
    [b.revenue, b.profit, b.converted, b.signups, b.sales, b.free, b.paid_out, b.days.length],
    [100, 45, 1, 2, 1, 1, 40, 7],
  );
  await raw(`select ops_change(${actor},${id},'void_cost')`);
  assert.equal((await one("select ops_business(1) value")).profit, 50);
  assert.deepEqual(await one("select new_value value from ops_history where action='kyc_review'"), {
    status: "approved",
  });
  const pause = `select ops_change(${actor},${id},'pause','Quote delay','instrument','XAUUSD',null,now()+interval '15 minutes')`;
  await raw(pause);
  await assert.rejects(raw(pause), /Overlapping/);
  await assert.rejects(raw("insert into positions(symbol) values('XAUUSD')"), /paused/);
  await assert.rejects(raw("insert into orders(id,symbol) values(gen_random_uuid(),'XAUUSD')"), /paused/);
  await raw("insert into positions(symbol) values('EURUSD');reset role");
  await raw(fill);
  assert.equal(await one("select status value from orders"), "working");
  assert.equal((await one(`select ops_terminal(${acct}) value`))[0].active, true);
  await raw(`set role service_role;select ops_change(${actor},${id},'cancel');reset role`);
  await raw(fill + ";" + fill);
  assert.equal(await one("select count(*)::int value from positions where symbol='XAUUSD'"), 1);
  const r = (await one("select ops_traders() value")).rows[0];
  assert.ok(r.seen_at);
  assert.equal(r.floating, 100);
  assert.equal(r.orders.length, 0);
  const schedule = `select ops_change(${actor},${order},'schedule','Platform update','both',null,now()+interval '25 hours',now()+interval '26 hours')`;
  await assert.rejects(raw(schedule.replace("25 hours", "23 hours")), /Invalid maintenance/);
  await raw(schedule);
  assert.equal(
    await one(
      "select starts_at>now() and show_popup and show_banner and audience='all' as value from broadcasts",
    ),
    true,
  );
  await raw("update ops_windows set starts_at=now()-interval '1 hour' where scope='both'");
  await assert.rejects(raw("insert into positions(symbol) values('EURUSD')"), /paused/);
  await raw("update positions set stop_loss=1; delete from positions;update orders set status='cancelled'");
  await raw(`select ops_change(${actor},${order},'cancel')`);
  assert.equal(await one("select count(*)::int value from broadcasts where status='archived'"), 1);
  await raw("insert into positions(symbol) values('EURUSD')");
  assert.equal(await one("select count(*)::int value from audit_logs"), 6);
  await raw(pause.replace(id, "gen_random_uuid()"));
  await raw(
    "update ops_windows set starts_at=now()-interval '5 minutes',ends_at=now()-interval '1 minute' where cancelled_at is null;insert into positions(symbol) values('XAUUSD')",
  );
  await raw("insert into customer_case_notes(id,customer_id,author_id,team) select gen_random_uuid(),id,id,'super_admin' from profiles limit 1");
  assert.equal(await one("select count(*)::int value from audit_logs where action='note_added'"),1);
  const rollback = readFileSync(new URL("../rollbacks/admin_operations_guards.sql", import.meta.url), "utf8");
  await raw(rollback);
  assert.equal(await one("select strpos(prosrc,'ops_paused') value from pg_proc where proname='fill_order'"),0);
  await raw("set role service_role");
  await assert.rejects(raw(fill), /permission denied/);
  console.log(
    "PASS rollback, note audit, access, owner-only presence, financials, queue retention, symbol isolation, resume once, maintenance, exits, expiry, audit",
  );
} catch (e) {
  console.error(e.message, e.position, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
