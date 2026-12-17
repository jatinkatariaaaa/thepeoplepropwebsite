"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAdminRole } from "@/lib/admin-context";

export function useAdminHeaderStatus() {
  const router = useRouter();
  const { role } = useAdminRole();
  const [displayName, setDisplayName] = useState("");
  const [counts, setCounts] = useState({ alerts: 0, tickets: 0 });

  useEffect(() => {
    if (role !== "super_admin") return;
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (document.hidden || loading) return;
      loading = true;
      const { data, count, error } = await supabase.from("admin_notifications")
        .select("id,title,severity,entity_type", { count: "exact" })
        .eq("is_read", false).order("created_at", { ascending: false }).limit(20);
      loading = false;
      if (!active || error) return;
      setCounts((prev) => ({ ...prev, alerts: count ?? prev.alerts }));
      const newest = data?.find((item) => item.entity_type === "infrastructure");
      if (!newest) return;
      try {
        if (sessionStorage.getItem("tpp.lastHealthAlert") === newest.id) return;
        sessionStorage.setItem("tpp.lastHealthAlert", newest.id);
      } catch { return; }
      const notify = newest.severity === "info" ? toast.success : toast.warning;
      notify(newest.title, {
        duration: 12000,
        action: { label: "View health", onClick: () => router.push("/admin/infrastructure-health") },
      });
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [role, router]);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) return;
      const [{ data: profile }, alerts, tickets] = await Promise.all([
        supabase.from("profiles").select("display_name, first_name").eq("id", session.user.id).maybeSingle(),
        supabase.from("admin_notifications").select("id", { count: "exact", head: true }).eq("is_read", false),
        supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("last_sender", "user").in("status", ["open", "in_progress"]),
      ]);
      setDisplayName(profile?.first_name || profile?.display_name?.split(" ")[0] || session.user.email?.split("@")[0] || "Admin");
      setCounts({ alerts: alerts.count ?? 0, tickets: tickets.count ?? 0 });
    })();
  }, []);

  return { displayName, counts };
}
