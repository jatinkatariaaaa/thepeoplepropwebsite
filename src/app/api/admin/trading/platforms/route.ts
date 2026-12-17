import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getAdminUser } from "@/lib/admin-auth";
import { adminJson } from "@/lib/admin-demo";

// GET /api/admin/trading/platforms
// Lightweight read used to populate dropdowns. Uses supabaseAdmin to avoid
// RLS join limitations on the client. ?full=1 returns whole rows for the Platforms page
// (its own reads go through here so a read-only demo viewer, who has no RLS access, sees them too).
export async function GET(request: Request) {
  try {
    const admin = await getAdminUser(request);

    const { data, error } = await supabaseAdmin
      .from("tpp_platforms")
      .select(new URL(request.url).searchParams.get("full") === "1" ? "*" : "id, name, server_name, is_active")
      .order("created_at", { ascending: true });

    if (error) throw error;

    return adminJson(admin, { platforms: data || [] });
  } catch (error: any) {
    if (error.message === "Unauthorized" || error.message === "Forbidden") {
      return NextResponse.json(
        { error: error.message },
        { status: error.message === "Unauthorized" ? 401 : 403 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
