import { supabaseAdmin } from "@/lib/supabase";
import { AdminPayoutsClient } from "./AdminPayoutsClient";
import { redirect } from "next/navigation";
import Link from "@/components/IntentLink";
import { getAdminUser } from "@/lib/admin-auth";
import { uuid } from "../customers/model";

export const revalidate = 0;

export default async function AdminPayoutsPage({ searchParams }: PageProps<"/admin/payouts">) {
  const { customer } = await searchParams;
  const payments = supabaseAdmin.from("payouts").select("*").order("created_at", { ascending: false });
  const people = supabaseAdmin.from("profiles").select("id, email, display_name, kyc_status");
  const trading = supabaseAdmin.from("accounts").select("id, label, balance, equity, starting_balance");
  if (customer !== undefined) {
    const admin = await getAdminUser().catch(() => null);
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

  return (
    <div>
      <h1 className="mb-5 font-bold">Payout requests</h1>
      {customer && <p className="mb-4 text-sm">Showing this customer only · <Link className="underline" href="/admin/payouts">All payouts</Link></p>}
      <AdminPayoutsClient key={customer || "all"}
        initialPayouts={enrichedPayouts}
      />
    </div>
  );
}
