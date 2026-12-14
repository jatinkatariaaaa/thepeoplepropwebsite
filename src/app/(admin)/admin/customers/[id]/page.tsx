import { notFound, redirect } from "next/navigation";
import { getAdminUser } from "@/lib/admin-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { canView, uuid, type ProfileData } from "../model";
import { Unavailable } from "../shared";
import CustomerProfile from "../CustomerProfile";

export default async function CustomerPage({params}:{params:Promise<{id:string}>}) {
  const admin = await getAdminUser().catch(()=>null);
  if (!admin || !canView(admin.role)) redirect("/admin");
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  const [record,login] = await Promise.all([
    supabaseAdmin.rpc("customer_360_profile",{p_scope:admin.role,p_customer:id}),
    supabaseAdmin.auth.admin.getUserById(id).catch(()=>null),
  ]);
  if (record.error) return <Unavailable/>;
  if (!record.data) notFound();
  return <CustomerProfile key={id} data={record.data as ProfileData} role={admin.role}
    lastLogin={login?.data?.user?.last_sign_in_at ?? null} loginError={!login || !!login.error} />;
}
