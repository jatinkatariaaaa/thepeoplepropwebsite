import "@/app/workspace.css";
import { AdminSidebar } from "@/components/admin/AdminSidebar";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase";
import { getAdminRole, getDemoAccessUntil } from "@/lib/admin-auth";
import { DemoBanner } from "@/components/admin/DemoBanner";
import { Toaster } from "sonner";
import { cn } from "@/lib/utils";
import styles from "../../(dashboard)/dashboard.module.css";
import {
  AdminRoleProvider,
  type AdminRole,
} from "@/lib/admin-context";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // The same rule the dashboard uses for its "Admin panel" button.
  let role: AdminRole | null = await getAdminRole(user.id);
  // A read-only demo login (admin_demo_access) sees the panel as a super admin would; its API calls are
  // refused for anything but reading (getAdminUser, and the proxy).
  const demoUntil = role ? null : await getDemoAccessUntil(user.id);
  if (demoUntil) role = "super_admin";
  if (!role) {
    const { data: hasDesk } = await supabaseAdmin.rpc("partner_desk_eligible", { p_user_id: user.id });
    redirect(hasDesk === true ? "/partner-desk" : "/dashboard");
  }

  return (
    // Same glass system and pearl canvas as the trader dashboard. The --ink-* variables the admin
    // pages were written with are remapped in globals.css (.admin-scope) to the glass palette.
    <div className={cn("workspace v2-scope admin-scope relative isolate min-h-screen overflow-x-clip antialiased", styles.light)}>
      <AdminRoleProvider role={role} readOnly={demoUntil !== null}>
        <AdminSidebar role={role} />
        <div className="lg:pl-[240px] flex flex-col min-h-screen">
          {demoUntil && <DemoBanner until={demoUntil} />}
          <AdminHeader />
          <main className="flex-1 p-4 sm:p-6 lg:px-8 lg:py-6">
            {children}
          </main>
        </div>
      </AdminRoleProvider>
      <Toaster position="bottom-right" />
    </div>
  );
}
