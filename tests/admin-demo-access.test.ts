import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { mock, test } from "node:test";

// Read-only demo logins (admin_demo_access): against a stand-in for Supabase and the session, every admin API
// route is called as a demo viewer. GETs must get through and write nothing; every other method must answer
// 403 before touching the database, the terminal or storage. Real admins and traders keep today's behaviour.
// Run from the repository root:
//   node --experimental-test-module-mocks --experimental-transform-types --import ./tests/support/register.mjs --test tests/admin-demo-access.test.ts

// Stand-in settings so the proxy and Supabase clients start; nothing here reaches a real project.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";

type Row = Record<string, unknown>;
const HOUR = 3_600_000;
const future = new Date(Date.now() + 24 * HOUR).toISOString();
const past = new Date(Date.now() - HOUR).toISOString();
const ID = "11111111-2222-4333-8444-555555555555";

const tables: Record<string, Row[]> = {
  admin_roles: [{ user_id: "owner", role: "super_admin" }, { user_id: "helper", role: "support" }],
  profiles: [
    { id: "owner", is_admin: true, email: "owner@example.test" },
    { id: "helper", is_admin: true, email: "helper@example.test" },
    { id: "demo", is_admin: false, email: "demo@example.test" },
    { id: "expired", is_admin: false, email: "expired@example.test" },
    { id: "revoked", is_admin: false, email: "revoked@example.test" },
    { id: "trader", is_admin: false, email: "trader@example.test" },
  ],
  admin_demo_access: [
    { user_id: "demo", expires_at: future, revoked_at: null },
    { user_id: "expired", expires_at: past, revoked_at: null },
    { user_id: "revoked", expires_at: future, revoked_at: past },
  ],
  support_tickets: [{ id: ID, user_id: "trader", admin_unread: true, subject: "Help", status: "open" }],
};

const writes: string[] = [];
const outbound: string[] = [];
let sessionUser: { id: string; email: string } | null = null;

function query(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  const rows = () => (tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
  const result = () => ({ data: rows(), error: null, count: rows().length });
  const builder: Record<string, unknown> = new Proxy({}, {
    get(_target, prop: string) {
      if (prop === "then") return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
      if (prop === "single" || prop === "maybeSingle") return async () => ({ data: rows()[0] ?? null, error: null });
      if (["insert", "update", "upsert", "delete"].includes(prop)) return () => (writes.push(`${table}.${prop}`), builder);
      if (prop === "eq") return (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder);
      if (prop === "is") return (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), builder);
      if (prop === "gt") return (c: string, v: unknown) => (filters.push((r) => String(r[c]) > String(v)), builder);
      if (prop === "in") return (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), builder);
      return () => builder;
    },
  });
  return builder;
}

const READ_RPCS = new Set(["customer_360_directory", "customer_360_profile", "referral_board", "referral_signup_list", "partner_desk_eligible"]);
const storageBucket = () => new Proxy({}, {
  get: (_t, prop: string) => async () => {
    if (!prop.startsWith("createSigned") && prop !== "list" && prop !== "download") writes.push(`storage.${prop}`);
    return { data: prop === "createSignedUrls" ? [] : null, error: null };
  },
});

mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => {} }),
    headers: async () => new Headers(),
  },
});
mock.module("next/cache", {
  namedExports: {
    unstable_cache: (fn: unknown) => fn,
    revalidateTag: () => {},
    revalidatePath: () => {},
    updateTag: () => {},
  },
});
const sessionClient = () => ({
  auth: {
    getUser: async () => ({ data: { user: sessionUser }, error: null }),
    getClaims: async () => ({ data: sessionUser ? { claims: { sub: sessionUser.id } } : null, error: null }),
  },
  from: query,
});
mock.module("@supabase/ssr", { namedExports: { createServerClient: sessionClient, createBrowserClient: sessionClient } });
globalThis.fetch = (async (input: unknown) => {
  outbound.push(String(input));
  return new Response(JSON.stringify({ error: "offline in tests" }), { status: 503 });
}) as typeof fetch;

const { supabaseAdmin } = await import("@/lib/supabase");
Object.assign(supabaseAdmin as object, {
  from: query,
  rpc: (name: string) => {
    if (!READ_RPCS.has(name)) writes.push(`rpc.${name}`);
    return query(`rpc:${name}`);
  },
  storage: { from: storageBucket },
  auth: {
    getUser: async () => ({ data: { user: sessionUser }, error: null }),
    admin: new Proxy({}, {
      get: (_t, prop: string) => async () => {
        if (prop !== "getUserById" && prop !== "listUsers") writes.push(`auth.admin.${prop}`);
        return { data: { user: null, users: [] }, error: null };
      },
    }),
  },
});

const auth = await import("@/lib/admin-auth");
const { hideSecrets, HIDDEN_IN_DEMO } = await import("@/lib/admin-demo");
const { BROADCAST_ADMIN_HEADER } = await import("@/lib/broadcasts");

const as = (id: string | null) => {
  sessionUser = id ? { id, email: `${id}@example.test` } : null;
  writes.length = 0;
  outbound.length = 0;
};
const request = (method: string, url = "http://localhost/api/admin/test") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", [BROADCAST_ADMIN_HEADER]: "1" },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify({ id: ID, userId: ID, platformId: ID, email: "x@example.test", role: "support", action: "approve", updates: [{ key: "brand_name", value: "x", category: "general" }] }),
  });
const refusal = async (promise: Promise<unknown>) => promise.then(() => null, (e: Error) => e.message);

test("a demo viewer reads like a super admin and never writes", async () => {
  as("demo");
  const reader = await auth.getAdminUser(request("GET"));
  assert.equal(reader.readOnly, true);
  assert.equal(reader.role, "super_admin");
  assert.equal((await auth.getAdminUser(request("HEAD"))).readOnly, true);
  assert.equal((await auth.requireRole(request("GET"), ["finance"])).readOnly, true);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(await refusal(auth.getAdminUser(request(method))), "Forbidden", method);
    assert.equal(await refusal(auth.requireRole(request(method), [])), "Forbidden", method);
  }
  // Server Functions call it without a request: refused.
  assert.equal(await refusal(auth.getAdminUser()), "Forbidden");
  assert.equal(await auth.getAdminRole("demo"), null, "never an admin role, so RLS and other checks refuse it");
});

test("expired, revoked and ordinary accounts get nothing; real admins are unchanged", async () => {
  for (const id of ["expired", "revoked", "trader"]) {
    as(id);
    assert.equal(await refusal(auth.getAdminUser(request("GET"))), "Forbidden", id);
  }
  as(null);
  assert.equal(await refusal(auth.getAdminUser(request("GET"))), "Unauthorized");
  as("owner");
  const owner = await auth.getAdminUser(request("POST"));
  assert.equal(owner.readOnly, false);
  assert.equal(owner.role, "super_admin");
  as("helper");
  assert.equal((await auth.getAdminUser(request("PATCH"))).role, "support");
  assert.equal(await refusal(auth.requireRole(request("POST"), ["finance"])), "Forbidden");
});

test("secrets are hidden from a demo viewer, data is not", () => {
  const hidden = hideSecrets({
    gateways: [{ gateway: "crypto", api_key: "k", secret_key: "s", webhook_secret: "w", webhook_url: "https://x", config: { ipn_secret: "i", note: "n" }, fee_percentage: 1 }],
    raw: [{ key: "smtp_pass", value: "p", category: "email" }, { key: "brand_name", value: "TPP", category: "general" }],
    settings: { email: { smtp_pass: "p", smtp_host: "h" } },
    accounts: [{ login: "123", password: "pw", profiles: { email: "t@example.test", display_name: "T" } }],
    logs: [{ old_value: { api_key: "old" }, new_value: { token: "t", value: 2 } }],
    platforms: [{ name: "TPP Terminal", api_key: "k", api_url: "https://api" }],
    empty: { api_key: null },
  });
  assert.deepEqual(hidden.gateways[0], { gateway: "crypto", api_key: HIDDEN_IN_DEMO, secret_key: HIDDEN_IN_DEMO, webhook_secret: HIDDEN_IN_DEMO, webhook_url: "https://x", config: { ipn_secret: HIDDEN_IN_DEMO, note: "n" }, fee_percentage: 1 });
  assert.deepEqual(hidden.raw, [{ key: "smtp_pass", value: HIDDEN_IN_DEMO, category: "email" }, { key: "brand_name", value: "TPP", category: "general" }]);
  assert.deepEqual(hidden.settings, { email: { smtp_pass: HIDDEN_IN_DEMO, smtp_host: "h" } });
  assert.deepEqual(hidden.accounts[0], { login: "123", password: HIDDEN_IN_DEMO, profiles: { email: "t@example.test", display_name: "T" } });
  assert.deepEqual(hidden.logs[0], { old_value: { api_key: HIDDEN_IN_DEMO }, new_value: { token: HIDDEN_IN_DEMO, value: 2 } });
  assert.deepEqual(hidden.platforms[0], { name: "TPP Terminal", api_key: HIDDEN_IN_DEMO, api_url: "https://api" });
  assert.deepEqual(hidden.empty, { api_key: null });
});

const routeFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? routeFiles(full) : name === "route.ts" ? [full] : [];
  });
const ADMIN_API = path.resolve("src/app/api/admin");
const routes = await Promise.all(routeFiles(ADMIN_API).map(async (file) => ({
  name: path.relative(ADMIN_API, path.dirname(file)).replaceAll("\\", "/"),
  handlers: (await import(pathToFileURL(file).href)) as Record<string, unknown>,
})));
const ctx = () => ({ params: Promise.resolve({ id: ID, userId: ID, pageKey: "home" }) });

test("every non-GET admin API handler answers a demo viewer 403 and changes nothing", async () => {
  let checked = 0;
  const problems: string[] = [];
  for (const { name, handlers } of routes) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const handler = handlers[method];
      if (typeof handler !== "function") continue;
      as("demo");
      const res = (await handler(request(method, `http://localhost/api/admin/${name}?user_id=${ID}&id=${ID}`), ctx())) as Response;
      // users PATCH answers 401 for anyone it does not accept as an admin.
      if (res.status !== 403 && !(name === "users" && res.status === 401)) problems.push(`${method} /api/admin/${name} answered ${res.status}`);
      if (writes.length) problems.push(`${method} /api/admin/${name} wrote ${writes.join(", ")}`);
      if (outbound.length) problems.push(`${method} /api/admin/${name} called out to ${outbound.join(", ")}`);
      checked++;
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(checked >= 40, `only ${checked} handlers found`);
});

test("every admin API GET lets a demo viewer read without writing", async () => {
  for (const { name, handlers } of routes) {
    if (typeof handlers.GET !== "function") continue;
    as("demo");
    const res = (await (handlers.GET as (r: Request, c: unknown) => Promise<Response>)(request("GET", `http://localhost/api/admin/${name}?type=revenue`), ctx()));
    assert.ok(res.status !== 401 && res.status !== 403, `GET /api/admin/${name} refused the demo viewer (${res.status})`);
    // Report exports log who exported (audit_logs); nothing else may be written.
    assert.deepEqual(writes.filter((w) => w !== "audit_logs.insert"), [], `GET /api/admin/${name} wrote ${writes.join(", ")}`);
  }
});

test("opening a ticket as a demo viewer leaves it unread for the team", async () => {
  const ticket = routes.find((r) => r.name === "tickets/[id]")!;
  as("demo");
  const res = await (ticket.handlers.GET as (r: Request, c: unknown) => Promise<Response>)(request("GET"), ctx());
  assert.notEqual(res.status, 403);
  assert.ok(!writes.includes("support_tickets.update"), "marked the ticket seen");
  as("owner");
  await (ticket.handlers.GET as (r: Request, c: unknown) => Promise<Response>)(request("GET"), ctx());
  assert.ok(writes.includes("support_tickets.update"), "a real admin still clears the unread mark");
});

test("an admin's own write still reaches the route (validation, not a refusal)", async () => {
  const roles = routes.find((r) => r.name === "roles")!;
  as("owner");
  const res = await (roles.handlers.POST as (r: Request) => Promise<Response>)(new Request("http://localhost/api/admin/roles", { method: "POST", body: "{}" }));
  assert.equal(res.status, 400);
  assert.deepEqual(writes, []);
});

test("customer notes refuse a demo viewer; customer search lets it read", async () => {
  const actions = await import("@/app/(admin)/admin/customers/actions");
  as("demo");
  const form = new FormData();
  form.set("action", "add");
  form.set("id", ID);
  form.set("body", "note");
  assert.deepEqual(await actions.updateCase(ID, form), { ok: false, message: "Access denied." });
  assert.deepEqual(writes, []);
  await actions.searchCustomers("", "all", 1);
  assert.deepEqual(writes, []);
});

test("the proxy refuses a demo viewer's admin API writes before any route runs", async () => {
  const { proxy } = await import("@/proxy");
  const { NextRequest } = await import("next/server");
  const call = (method: string, url: string) => proxy(new NextRequest(url, { method }));
  as("demo");
  const blocked = await call("POST", "http://localhost/api/admin/roles");
  assert.equal(blocked.status, 403);
  assert.match((await blocked.json()).error, /read-only demo/);
  assert.notEqual((await call("GET", "http://localhost/api/admin/roles")).status, 403);
  as("owner");
  assert.notEqual((await call("POST", "http://localhost/api/admin/roles")).status, 403);
});
