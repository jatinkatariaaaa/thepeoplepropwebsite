import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { requireRole } from "@/lib/admin-auth";

export async function GET(request: Request) {
  try {
    await requireRole(request, ["super_admin"]);

    const { searchParams } = new URL(request.url);
    const action = searchParams.get("action") || "";
    const entity_type = searchParams.get("entity_type") || "";
    const admin_email = searchParams.get("admin_email") || "";
    const search = (searchParams.get("search") ?? "")
      .replace(/[^\p{L}\p{N}@. _+-]/gu, "")
      .trim()
      .slice(0, 100);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const valid = (s: string) =>
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s;
    if ((from && !valid(from)) || (to && !valid(to)) || (from && to && from > to)) {
      return NextResponse.json({ error: "Invalid date range." }, { status: 400 });
    }
    const page = Math.max(1, Math.min(100000, parseInt(searchParams.get("page") || "1", 10) || 1));
    const limit = Math.max(1, Math.min(200, parseInt(searchParams.get("limit") || "50", 10) || 50));
    const offset = (page - 1) * limit;

    let query = supabaseAdmin.from("ops_history").select("*", { count: "exact" });

    if (from) query = query.gte("created_at", from + "T00:00:00+05:30");
    if (to)
      query = query.lt("created_at", new Date(Date.parse(to + "T00:00:00+05:30") + 86400000).toISOString());
    if (action) query = query.eq("action", action);
    if (entity_type) query = query.eq("entity_type", entity_type);
    if (admin_email) query = query.ilike("admin_email", `%${admin_email}%`);
    if (search)
      query = query.or(
        `entity_id.ilike.%${search}%,action.ilike.%${search}%,entity_type.ilike.%${search}%,admin_email.ilike.%${search}%`,
      );

    const {
      data: logs,
      count,
      error,
    } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;

    return NextResponse.json(
      { logs: logs || [], total: count || 0, page, limit },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (!(error instanceof Error))
      return NextResponse.json({ error: "Activity unavailable." }, { status: 500 });
    if (error.message === "Unauthorized" || error.message === "Forbidden") {
      return NextResponse.json(
        { error: error.message },
        { status: error.message === "Unauthorized" ? 401 : 403 },
      );
    }
    return NextResponse.json({ error: "Activity unavailable." }, { status: 500 });
  }
}
