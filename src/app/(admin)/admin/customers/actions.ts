"use server";

import { revalidatePath } from "next/cache";
import { getAdminReader, getAdminUser } from "@/lib/admin-auth";
import { hideSecrets } from "@/lib/admin-demo";
import { supabaseAdmin } from "@/lib/supabase";
import { base, canView, uuid, visibleQueues, type Directory, type Queue } from "./model";

/** Reads only, so a read-only demo viewer may use it too (getAdminReader). */
export async function searchCustomers(search:string,queue:Queue,page:number): Promise<Directory | null> {
  const admin = await getAdminReader().catch(() => null);
  if (!admin || !canView(admin.role) || !visibleQueues(admin.role).includes(queue) ||
    typeof search !== "string" || search.length > 128 || !Number.isInteger(page) || page < 1 || page > 100000) return null;
  const { data,error } = await supabaseAdmin.rpc("customer_360_directory",{
    p_scope:admin.role,p_search:search.trim(),p_queue:queue,p_page:page,
  });
  if (error) return null;
  return (admin.readOnly ? hideSecrets(data) : data) as Directory;
}

type Result = { ok: true } | { ok: false; message: string };
const failure = (message: string): Result => ({ ok: false, message });

export async function updateCase(customer: string, form: FormData): Promise<Result> {
  // getAdminUser() without a request never lets a read-only demo viewer through.
  const admin = await getAdminUser().catch(() => null);
  if (!admin || !canView(admin.role)) return failure("Access denied.");
  if (typeof customer !== "string" || !uuid.test(customer) || !(form instanceof FormData)) return failure("Invalid request.");
  const action = form.get("action");
  const id = form.get("id");
  if (typeof id !== "string" || !uuid.test(id)) return failure("Invalid note.");
  if (action === "add") {
    const body = String(form.get("body") ?? "").trim();
    const due = String(form.get("due") ?? "");
    if (!body || body.length > 2000) return failure("Enter a note of up to 2,000 characters.");
    if (due && (!/^\d{4}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) ||
      new Date(due).toISOString().slice(0,10) !== due)) return failure("Choose a valid follow-up date.");
    const { error } = await supabaseAdmin.from("customer_case_notes").insert({
      id, customer_id:customer, author_id:admin.user.id, team:admin.role, body, due_on:due || null,
    });
    if (error) return failure(error.code === "23505" ? "This note was already saved. Refresh to see it." : "Could not save the note.");
  } else if (action === "complete") {
    let q = supabaseAdmin.from("customer_case_notes").update({
      completed_at:new Date().toISOString(), completed_by:admin.user.id,
    }).eq("customer_id",customer).eq("id",id).is("completed_at",null).not("due_on","is",null);
    if (admin.role !== "super_admin") q = q.eq("team",admin.role);
    const { data,error } = await q.select("id").maybeSingle();
    if (error || !data) return failure("Follow-up unavailable or already completed. Refresh to check.");
  } else return failure("Unknown action.");
  revalidatePath(base + "/" + customer);
  revalidatePath(base);
  return {ok:true};
}
