import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const {PGlite} = createRequire(resolve(process.argv[2] ?? ".", "package.json"))("@electric-sql/pglite");
const db = new PGlite();
const run = s=>db.exec(s);
const val = async s=>(await db.query(s)).rows[0].v;
const id = n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,"0")+"'";
const seen = n=>"select public.read_support_replies("+id(1)+",array["+id(n)+"]::uuid[]) v";
const status = n=>"select trader_read_at::text v from ticket_messages where id="+id(n);
try {
  await run(`
    create schema private; create schema auth; create role authenticated; create role anon;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.uid')::uuid $$;
    create table support_tickets(id uuid primary key,user_id uuid,last_sender text,last_message_at timestamptz,user_seen_at timestamptz,user_unread boolean);
    create table ticket_messages(id uuid primary key,ticket_id uuid,created_at timestamptz,sender_role text,message text);
    insert into support_tickets values(${id(1)},${id(2)},'admin','2026-12-01',null,true);
    insert into ticket_messages values(${id(3)},${id(1)},'2026-11-30','admin','older');
  `);
  await run("begin;"+readFileSync(new URL("../migrations/20261215154553_support_read_receipts.sql",import.meta.url),"utf8")+"commit;");
  await run(`
    insert into ticket_messages values(${id(4)},${id(1)},'2026-12-01','admin','latest',now()),
      (${id(5)},${id(1)},'2026-11-29','user','user message',now()),
      (${id(6)},${id(7)},'2026-11-29','admin','other ticket',now());
    set test.uid=${id(9)}; set role anon;
  `);
  await assert.rejects(val(seen(4)), /permission denied/);
  await run("set role authenticated");
  assert.equal(await val(seen(4)),false);
  await run("reset role");
  assert.equal(await val(status(4)),null);
  await run("set test.uid="+id(2)+"; set role authenticated");
  for (const n of [3,5,6]) assert.equal(await val(seen(n)),false);
  await run("reset role");
  assert.ok(await val(status(3)));
  for(const n of [4,5,6]) assert.equal(await val(status(n)),null);
  assert.equal(await val("select user_seen_at v from support_tickets"),null);
  assert.equal(await val(seen(4)),true);
  const first = await val(status(4));
  assert.ok(first);
  await val(seen(4));
  assert.equal(await val(status(4)),first);
  assert.ok(await val("select user_seen_at v from support_tickets"));
  await run("update ticket_messages set message='edited' where id="+id(4));
  assert.equal(await val(status(4)),null);
  console.log("PASS ticket ownership, role, latest reply, independent receipts, timestamp, edit reset");
} finally {await db.close()}
