"use server";
import { getAdminUser } from "@/lib/admin-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { symbols, type Snapshot, type View } from "./model";

export async function readOperations(view: View, days = 30): Promise<Snapshot | null> {
  const admin = await getAdminUser().catch(() => null);
  if (admin?.role !== "super_admin") return null;
  if (view === "analytics" && [1, 7, 30, 90].includes(days)) {
    const { data, error } = await supabaseAdmin.rpc("ops_business", { p_days: days });
    return error || !data ? null : { ...data, view, days };
  }
  if (view === "traders") {
    const { data, error } = await supabaseAdmin.rpc("ops_traders");
    return error || !data ? null : { ...data, view };
  }
  if (view !== "maintenance" && view !== "emergency") return null;
  const at = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("ops_windows")
    .select("id,scope,symbol,reason,starts_at,ends_at,cancelled_at")
    .is("cancelled_at", null)
    .gt("ends_at", at)
    .order("starts_at");
  return error ? null : { view, at, windows: data ?? [] };
}

export async function changeOperations(form: FormData): Promise<string | null> {
  const admin = await getAdminUser().catch(() => null);
  if (admin?.role !== "super_admin" || !(form instanceof FormData)) return "Access denied.";
  const field = (k: string) => String(form.get(k) ?? "").trim();
  const action = field("action"),
    id = field("id"),
    reason = field("reason");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
    return "Refresh and retry.";
  const params: Record<string, unknown> = { p_actor: admin.user.id, p_id: id, p_action: action };
  if (action === "pause" || action === "schedule") {
    if (reason.length < 5 || reason.length > 180) return "Enter a public reason of 5–180 characters.";
    params.p_reason = reason;
    if (action === "pause") {
      const minutes = Number(field("minutes")),
        symbol = field("symbol");
      if (
        ![5, 15, 30, 60, 240, 720].includes(minutes) ||
        !symbols.includes(symbol) ||
        field("confirm") !== symbol
      )
        return "Type the exact symbol to confirm.";
      params.p_scope = "instrument";
      params.p_symbol = symbol;
      params.p_end = new Date(Date.now() + minutes * 60000).toISOString();
    } else {
      const scope = field("scope"),
        start = field("start"),
        end = field("end");
      if (
        !["checkout", "trading", "both"].includes(scope) ||
        ![start, end].every((x) => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(x))
      )
        return "Check the maintenance schedule.";
      const a = Date.parse(start + ":00+05:30"),
        b = Date.parse(end + ":00+05:30");
      if (!(a >= Date.now() + 86400000 && a <= Date.now() + 180 * 86400000 && b > a && b - a <= 172800000))
        return "Start 24 hours to 180 days from now. Maximum duration is 48 hours.";
      Object.assign(params, {
        p_scope: scope,
        p_start: new Date(a).toISOString(),
        p_end: new Date(b).toISOString(),
      });
    }
  } else if (action === "record_cost") {
    if (
      !/^\d{1,9}(\.\d{1,2})?$/.test(field("amount")) ||
      Number(field("amount")) <= 0 ||
      reason.length < 3 ||
      reason.length > 100 ||
      !/^\d{4}-\d\d-\d\d$/.test(field("date"))
    )
      return "Check the expense, amount and date.";
    Object.assign(params, { p_amount: field("amount"), p_date: field("date"), p_reason: reason });
  } else if (!["void_cost", "cancel"].includes(action)) return "Invalid operation.";
  const { error } = await supabaseAdmin.rpc("ops_change", params);
  if (!error) return null;
  if (error.message.includes("Overlapping window")) return "An overlapping window already exists.";
  return "Change could not be confirmed. Refresh and check the current state before retrying.";
}
