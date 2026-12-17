import { NextResponse } from "next/server";

/**
 * Read-only demo access to the admin panel (admin_demo_access, managed on /admin/roles).
 *
 * A demo viewer sees the panel's real data, as the owner chose, but never the keys and passwords in
 * it: payment gateway keys and webhook secrets, the SMTP password, platform API keys, trading account
 * passwords, share tokens. Those would let it act outside the panel, so every admin response a demo
 * viewer gets passes through hideSecrets first.
 */
export const DEMO_MAX_HOURS = 7 * 24;
export const DEMO_DEFAULT_HOURS = 24;
export const DEMO_READ_ONLY_MESSAGE = "This is a read-only demo login. Changes are turned off.";
export const HIDDEN_IN_DEMO = "•••••• (hidden in demo)";

const SECRET_KEY =
  /^(password|passwd|smtp_pass|api_key|apikey|secret|secret_key|client_secret|private_key|token|access_token|refresh_token|service_role_key|webhook_secret|ipn_secret)$|(_secret|_password|_token|_api_key|_private_key)$/i;

function isSecretKey(key: string) {
  return SECRET_KEY.test(key);
}

/** A copy of value with every secret-named field (at any depth) replaced. Key/value setting rows count too. */
export function hideSecrets<T>(value: T): T {
  return hide(value) as T;
}

function hide(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hide);
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(source)) {
    out[key] = isSecretKey(key) && field !== null && field !== "" ? HIDDEN_IN_DEMO : hide(field);
  }
  // admin_settings and similar rows: { key: "smtp_pass", value: "..." }
  if (typeof source.key === "string" && isSecretKey(source.key) && "value" in source && source.value) {
    out.value = HIDDEN_IN_DEMO;
  }
  return out;
}

/** NextResponse.json for an admin GET route: secrets hidden when the caller is a demo viewer. */
export function adminJson(admin: { readOnly: boolean }, body: unknown, init?: ResponseInit) {
  return NextResponse.json(admin.readOnly ? hideSecrets(body) : body, init);
}
