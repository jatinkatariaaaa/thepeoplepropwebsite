import { supabaseAdmin } from "@/lib/supabase";
import { AdminPayoutsClient } from "./AdminPayoutsClient";
import { redirect } from "next/navigation";
import Link from "@/components/IntentLink";
import { getAdminReader } from "@/lib/admin-auth";
import { uuid } from "../customers/model";

export const revalidate = 0;

export default async function AdminPayoutsPage({ searchParams }: PageProps<"/admin/payouts">) {
  const { customer } = await searchParams;
  const payments = supabaseAdmin.from("payouts").select("*").order("created_at", { ascending: false });
  const people = supabaseAdmin.from("profiles").select("id, email, display_name, kyc_status");
  const trading = supabaseAdmin.from("accounts").select("id, label, balance, equity, starting_balance");
  if (customer !== undefined) {
    const admin = await getAdminReader().catch(() => null);
    if (!admin || !["super_admin","finance"].includes(admin.role) || typeof customer !== "string" || !uuid.test(customer)) redirect("/admin");
    payments.eq("user_id", customer);
    people.eq("id", customer);
    trading.eq("user_id", customer);
  }
  const [ { data: payouts }, { data: profiles }, { data: accounts } ] = await Promise.all([
    payments, people, trading
  ]);

  const profilesMap = Object.fromEntries((profiles ?? []).map(p => [p.id, p]));
  const accountsMap = Object.fromEntries((accounts ?? []).map(a => [a.id, a]));

  const enrichedPayouts = (payouts || []).map(payout => ({
    ...payout,
    profiles: profilesMap[payout.user_id] || null,
    kyc_status: profilesMap[payout.user_id]?.kyc_status ?? null,
    accounts: accountsMap[payout.account_id] || null,
    profit: payout.profit ?? 0,
    profit_split: payout.profit_split ?? 0,
  }));

  const statusCounts = {
    pending: enrichedPayouts.filter(p => p.status === "pending").length,
    paid: enrichedPayouts.filter(p => p.status === "paid").length,
    rejected: enrichedPayouts.filter(p => p.status === "rejected").length,
  };

  const totalPendingAmount = enrichedPayouts
    .filter(p => p.status === "pending")
    .reduce((sum, p) => sum + Number(p.amount), 0);

  const totalPaidAmount = enrichedPayouts
    .filter(p => p.status === "paid")
    .reduce((sum, p) => sum + Number(p.amount), 0);

  return (
    <div className="max-w-7xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out">
      <div className="mb-8">
        <h1 className="text-2xl font-display font-bold text-[var(--ink-950)] mb-2">Payout Management</h1>
        <p className="text-[var(--ink-500)]">Review, approve, and process trader withdrawal requests with fraud detection.</p>
      </div>

      {customer && <p className="mb-4 text-sm">Showing this customer only · <Link className="underline" href="/admin/payouts">All payouts</Link></p>}
      <AdminPayoutsClient key={customer || "all"}
        initialPayouts={enrichedPayouts}
        statusCounts={statusCounts}
        totalPendingAmount={totalPendingAmount}
        totalPaidAmount={totalPaidAmount}
      />
    </div>
  );
}
