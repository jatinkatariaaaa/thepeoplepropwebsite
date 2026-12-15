"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { validId } from "@/lib/trader-insights";

export async function shareMetrics(account: string, enable: boolean) {
  const user = await getSessionUser();
  if (!user || !validId(account) || typeof enable !== "boolean") return { error: true };
  const { data: owned } = await supabaseAdmin
    .from("accounts")
    .select("id")
    .eq("id", account)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!owned) return { error: true };
  const token = enable ? randomUUID() : null;
  const { error } = enable
    ? await supabaseAdmin
        .from("performance_links")
        .upsert(
          { account_id: account, user_id: user.id, token, created_at: new Date().toISOString() },
          { onConflict: "account_id" },
        )
    : await supabaseAdmin.from("performance_links").delete().eq("account_id", account).eq("user_id", user.id);
  if (error) return { error: true };
  revalidatePath("/dashboard/insights");
  return { token };
}
