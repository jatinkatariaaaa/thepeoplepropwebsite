import "@/app/workspace.css";
import "./admin-workspace.css";
import "./admin-records.css";
import { AdminWorkspace } from "@/components/admin/AdminWorkspace";
import { redirect } from "next/navigation";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase";
import { getAdminRole } from "@/lib/admin-auth";
import { Toaster } from "sonner";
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
  const role: AdminRole | null = await getAdminRole(user.id);
  if (!role) {
    const { data: hasDesk } = await supabaseAdmin.rpc("partner_desk_eligible", { p_user_id: user.id });
    redirect(hasDesk === true ? "/partner-desk" : "/dashboard");
  }

  return (
    <AdminRoleProvider role={role}>
      <AdminWorkspace role={role}>
        {children}
        <Toaster position="bottom-right" />
      </AdminWorkspace>
    </AdminRoleProvider>
  );
}
