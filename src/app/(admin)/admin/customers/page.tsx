import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/admin-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { canView, type Directory } from "./model";
import Customers from "./Customers";
import { Unavailable } from "./shared";

export default async function CustomerDirectory() {
  const admin = await getAdminUser().catch(() => null);
  if (!admin || !canView(admin.role)) redirect("/admin");
  const { data,error } = await supabaseAdmin.rpc("customer_360_directory",{
    p_scope:admin.role,p_search:"",p_queue:"all",p_page:1,
  });
  if (error || !data) return <Unavailable />;
  return <Customers initial={data as Directory} role={admin.role} />;
}
