import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { logAudit, requireRole } from "@/lib/admin-auth";

export async function POST(request: Request) {
  try {
    let user: { id: string; email?: string };
    try {
      user = (await requireRole(request, ["super_admin", "support"])).user;
    } catch (e) {
      const m = (e as Error).message;
      return NextResponse.json({ error: m }, { status: m === "Unauthorized" ? 401 : 403 });
    }

    const { accountId, status, phase } = await request.json();

    if (!accountId || !status) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
    }

    // Update the account
    const updateData: { status: string; phase?: string } = { status };
    if (phase) {
      updateData.phase = phase;
    }

    const { data: before, error: readError } = await supabaseAdmin
      .from("accounts")
      .select("status,phase")
      .eq("id", accountId)
      .maybeSingle();
    if (readError || !before) return NextResponse.json({ error: "Account unavailable." }, { status: 409 });
    const { data: changed, error } = await supabaseAdmin
      .from("accounts")
      .update(updateData)
      .eq("id", accountId)
      .eq("status", before.status)
      .eq("phase", before.phase)
      .select("status,phase")
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!changed)
      return NextResponse.json({ error: "Account changed. Refresh before retrying." }, { status: 409 });
    await logAudit({
      adminId: user.id,
      adminEmail: user.email || "",
      action: "update_account",
      entityType: "trading_account",
      entityId: accountId,
      oldValue: before,
      newValue: changed,
      request,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Admin account update error:", error);
    return NextResponse.json({ error: "Unable to update the account." }, { status: 500 });
  }
}
