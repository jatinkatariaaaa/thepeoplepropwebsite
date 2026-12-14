import type { AdminRole } from "@/lib/admin-context";

export const base = "/admin/customers";
export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export type Scope = Exclude<AdminRole, "marketing">;
export function canView(role?: string): role is Scope {
  return role === "super_admin" || role === "finance" || role === "support";
}
export const queues = {
  all: "All customers", due: "Due today or overdue", reply: "Awaiting reply", payout: "Payout pending",
  kyc: "KYC review", scheduled: "All follow-ups", restricted: "Restricted",
};
export type Queue = keyof typeof queues;
export function visibleQueues(role: Scope) {
  return (Object.keys(queues) as Queue[]).filter(q =>
    !(role === "support" && q === "payout") && !(role === "finance" && q === "reply"));
}
export type Customer = {
  id: string; name: string | null; email: string | null; status: string;
  phone_number: string | null; kyc_status: string; created_at: string; next_due: string | null;
  due: boolean; reply: boolean; payout: boolean; review: boolean; restricted: boolean;
};
export type Directory = { rows: Customer[]; counts: Record<Queue, number>; total: number };
type Created = {id: string; created_at: string};
type Account = Created & {
  account_number: string; program_key: string; phase_index: number; phase: string; crm_status: string;
  terminal_status: string | null; terminal_id: string | null; starting_balance: number; equity: number | null;
  balance: number | null; positions: number; working: number; updated_at: string | null;
  passed_at: string | null; breached_at: string | null; breach_reason: string | null;
};
type Ticket = Created & {subject:string; status:string; priority:string; last_sender:string; updated_at:string};
type Purchase = Created & {
  order_id:string; invoice_number:string; kind:string; program_key:string; account_size:number;
  price_amount:number; payment_status:string; promo_code:string; paid_at:string | null; refund_status:string; refund_amount:number;
};
export type Note = Created & { body:string; team:Scope; due_on:string | null; completed_at:string | null; author:string; closer:string | null };
export type ProfileData = {
  profile: { id:string; name:string | null; email:string | null; phone:string | null; country:string | null; status:string; kyc:string; joined:string };
  accounts: Account[] | null; tickets: Ticket[] | null; orders: Purchase[] | null;
  kyc: (Created & { document_type:string; status:string; reviewed_at:string | null })[];
  payouts: (Created & { amount:number; status:string; processed_at:string | null })[] | null;
  paid:number | null; paid_out:number | null;
  affiliate: {code:string; referrals:number; earnings:number; pending:number; status:string} | null;
  certificates: {number:string; kind:string; status:string; issued_at:string}[] | null;
  notes:Note[]; today:string;
};
export function date(value?: string | null, time = false) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Kolkata",
    ...(time ? {hour:"2-digit", minute:"2-digit"} as const : {})}).format(new Date(value));
}
export function money(value: number | null) {
  return value == null ? "—" : new Intl.NumberFormat("en-US", { style:"currency", currency:"USD", minimumFractionDigits:0,maximumFractionDigits:2 }).format(value);
}
export const label = (value?: string | null) => value?.replace(/[_-]/g," ") || "—";
export const needsReply = (t:Ticket) => ["open","in_progress"].includes(t.status) && t.last_sender === "user";
