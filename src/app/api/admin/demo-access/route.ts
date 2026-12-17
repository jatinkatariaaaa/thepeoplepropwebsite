import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getAdminRole, logAudit, requireRole } from "@/lib/admin-auth";
import { DEMO_DEFAULT_HOURS, DEMO_MAX_HOURS, adminJson } from "@/lib/admin-demo";
import { refreshSidebarFlags } from "@/lib/sidebar-flags";

export const dynamic = "force-dynamic";

/**
 * Read-only demo logins for the admin panel (admin_demo_access). Super admins grant one to an existing
 * account for up to 7 days and can revoke it at once. The account's owner sets its password themselves
 * (normal sign-up or "Forgot password"); nothing here sees or sets one.
 */

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : "Request failed";
  if (message === "Unauthorized") return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  if (message === "Forbidden") return NextResponse.json({ error: "Only Super Admins can manage demo logins." }, { status: 403 });
  console.error("Demo access request failed:", message);
  return NextResponse.json({ error: "The request could not be completed. Please try again." }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const admin = await requireRole(request, ["super_admin"]);
    const { data, error } = await supabaseAdmin
      .from("admin_demo_access")
      .select("user_id, granted_at, expires_at, revoked_at")
      .order("granted_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    const ids = (data ?? []).map((row) => row.user_id);
    const people = new Map<string, { email: string | null; display_name: string | null }>();
    if (ids.length) {
      const { data: profiles, error: profileError } = await supabaseAdmin
        .from("profiles").select("id, email, display_name").in("id", ids);
      if (profileError) throw profileError;
      for (const p of profiles ?? []) people.set(p.id, p);
    }
    const now = Date.now();
    const logins = (data ?? []).map((row) => ({
      ...row,
      email: people.get(row.user_id)?.email ?? null,
      display_name: people.get(row.user_id)?.display_name ?? null,
      active: !row.revoked_at && Date.parse(row.expires_at) > now,
    }));
    return adminJson(admin, { logins }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/** POST { email, hours } — grant (or renew) read-only demo access to an existing account. */
export async function POST(request: Request) {
  try {
    const admin = await requireRole(request, ["super_admin"]);
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const hours = body?.hours === undefined ? DEMO_DEFAULT_HOURS : body.hours;
    if (!email || email.length > 254 || !email.includes("@")) {
      return NextResponse.json({ error: "Enter the email of the demo account." }, { status: 400 });
    }
    if (!Number.isInteger(hours) || hours < 1 || hours > DEMO_MAX_HOURS) {
      return NextResponse.json({ error: "Choose between 1 hour and 7 days." }, { status: 400 });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles").select("id, email").eq("email", email).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) {
      return NextResponse.json({
        error: "No account uses that email yet. Sign up on the website with it first (you choose the password there), then grant demo access here.",
      }, { status: 404 });
    }
    if (profile.id === admin.user.id || (await getAdminRole(profile.id)) !== null) {
      return NextResponse.json({ error: "That account is an admin already. Use a separate account for the demo." }, { status: 400 });
    }

    const grantedAt = new Date();
    const row = {
      user_id: profile.id,
      granted_at: grantedAt.toISOString(),
      expires_at: new Date(grantedAt.getTime() + hours * 3_600_000).toISOString(),
      granted_by: admin.user.id,
      revoked_at: null,
      revoked_by: null,
    };
    const { data: saved, error } = await supabaseAdmin
      .from("admin_demo_access").upsert(row, { onConflict: "user_id" }).select().single();
    if (error) throw error;

    await logAudit({
      adminId: admin.user.id, adminEmail: admin.email, action: "grant_demo_access",
      entityType: "admin_demo_access", entityId: profile.id, newValue: { email, hours, expires_at: saved.expires_at }, request,
    });
    refreshSidebarFlags();
    return NextResponse.json({ success: true, login: saved });
  } catch (error) {
    return fail(error);
  }
}

/** DELETE ?user_id= — end a demo login's access now. */
export async function DELETE(request: Request) {
  try {
    const admin = await requireRole(request, ["super_admin"]);
    const userId = new URL(request.url).searchParams.get("user_id") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "user_id required" }, { status: 400 });

    const { data, error } = await supabaseAdmin
      .from("admin_demo_access")
      .update({ revoked_at: new Date().toISOString(), revoked_by: admin.user.id })
      .eq("user_id", userId).is("revoked_at", null)
      .select("user_id, expires_at, revoked_at");
    if (error) throw error;

    if (data?.length) {
      await logAudit({
        adminId: admin.user.id, adminEmail: admin.email, action: "revoke_demo_access",
        entityType: "admin_demo_access", entityId: userId, newValue: data[0], request,
      });
    }
    refreshSidebarFlags();
    return NextResponse.json({ success: true, revoked: data?.length ?? 0 });
  } catch (error) {
    return fail(error);
  }
}
