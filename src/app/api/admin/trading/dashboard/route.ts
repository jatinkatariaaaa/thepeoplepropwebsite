import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getAdminUser } from "@/lib/admin-auth";
import { adminJson } from "@/lib/admin-demo";

export const dynamic = "force-dynamic";

// GET /api/admin/trading/dashboard
// The Risk dashboard's reads: the latest alerts and every active account with its rules. They used to run
// in the browser under RLS; here they run on the server so a read-only demo viewer sees them too.
export async function GET(request: Request) {
  try {
    const admin = await getAdminUser(request);
    const [alerts, accounts] = await Promise.all([
      supabaseAdmin
        .from("trading_alerts")
        .select("id, account_id, type, message, created_at, trading_accounts(account_number)")
        .order("created_at", { ascending: false })
        .limit(10),
      supabaseAdmin
        .from("trading_accounts")
        .select(`
          id, account_number, starting_balance, equity, current_daily_drawdown, current_max_drawdown,
          profiles(display_name),
          trading_rules(max_daily_drawdown_pct, max_overall_drawdown_pct, profit_target_pct)
        `)
        .eq("status", "active"),
    ]);
    if (alerts.error) throw alerts.error;
    if (accounts.error) throw accounts.error;
    return adminJson(admin, { alerts: alerts.data ?? [], accounts: accounts.data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load the risk dashboard";
    if (message === "Unauthorized" || message === "Forbidden") {
      return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 403 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
