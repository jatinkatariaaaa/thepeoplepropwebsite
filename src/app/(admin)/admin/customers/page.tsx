import { redirect } from "next/navigation";
import { getAdminReader } from "@/lib/admin-auth";
import { hideSecrets } from "@/lib/admin-demo";
import { supabaseAdmin } from "@/lib/supabase";
import { canView, type Directory } from "./model";
import Customers from "./Customers";
import { Unavailable } from "./shared";

export default async function CustomerDirectory() {
  const admin = await getAdminReader().catch(() => null);
  if (!admin || !canView(admin.role)) redirect("/admin");
  const { data,error } = await supabaseAdmin.rpc("customer_360_directory",{
    p_scope:admin.role,p_search:"",p_queue:"all",p_page:1,
  });
  if (error || !data) return <Unavailable />;
  const initial = (admin.readOnly ? hideSecrets(data) : data) as Directory;
  return <Customers initial={initial} role={admin.role} />;
}
