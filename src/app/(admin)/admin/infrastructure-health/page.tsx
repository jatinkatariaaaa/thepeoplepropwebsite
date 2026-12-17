import { redirect } from "next/navigation";
import { getAdminReader } from "@/lib/admin-auth";
import { supabaseAdmin } from "@/lib/supabase";
import HealthView from "./HealthView";

export default async function HealthPage() {
  const admin = await getAdminReader().catch(() => null);
  if (admin?.role !== "super_admin") redirect("/dashboard");

  return <HealthView {...await readMonitor()} />;
}

async function readMonitor() {
  const [health, incidents] = await Promise.all([
    supabaseAdmin.from("infrastructure_health").select("checks,evaluated_at,sampled_at").eq("id", 1).single(),
    supabaseAdmin.from("infrastructure_incidents")
      .select("id,label,detail,severity,opened_at,resolved_at")
      .order("resolved_at", { ascending: false, nullsFirst: true })
      .order("opened_at", { ascending: false }).limit(30),
  ]);

  return {
    snapshot: health.error ? null : health.data,
    incidents: incidents.error ? null : incidents.data,
    renderedAt: Date.now(),
  };
}
