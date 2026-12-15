import { supabaseAdmin } from "@/lib/supabase";
import { logAudit } from "@/lib/admin-auth";
import { reopenNotification, reopenReply, windowClosed, type PendingActivation } from "@/lib/activation-window";

/**
 * Staff reopening the window to pay an Access fee. The trader is always told:
 * as a reply on the support ticket when the desk does it from one, otherwise as a dashboard notification.
 */

export class ActivationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A trader's passed Access accounts that are still waiting for their fee (none issued yet). */
export async function pendingActivations(userId: string): Promise<PendingActivation[]> {
  const { data, error } = await supabaseAdmin
    .from("trading_accounts")
    .select("id, starting_balance, activation_fee, activation_due_at")
    .eq("user_id", userId)
    .eq("status", "passed")
    .gt("activation_fee", 0)
    .order("passed_at", { ascending: false });
  if (error) throw error;
  if (!data?.length) return [];
  const { data: next, error: nextError } = await supabaseAdmin
    .from("trading_accounts")
    .select("previous_account_id")
    .in("previous_account_id", data.map((a) => a.id));
  if (nextError) throw nextError;
  const issued = new Set((next ?? []).map((n) => n.previous_account_id));
  return data
    .filter((a) => !issued.has(a.id))
    .map((a) => ({ id: a.id, starting_balance: Number(a.starting_balance), activation_fee: Number(a.activation_fee), activation_due_at: a.activation_due_at }));
}

type Admin = { user: { id: string }; email: string };

export type ReopenResult = {
  until: string;
  reopened: boolean;
  /** how the trader was told; null when the window moved but the message could not be saved */
  messaged: "ticket" | "notification" | null;
};

export async function reopenActivation(opts: { accountId: string; hours: number; admin: Admin; ticketId?: string; request?: Request }): Promise<ReopenResult> {
  const hours = Math.min(720, Math.max(1, Math.round(Number(opts.hours)) || 48));

  const { data: account, error } = await supabaseAdmin
    .from("trading_accounts")
    .select("id, user_id, status, starting_balance, activation_fee, activation_due_at")
    .eq("id", opts.accountId)
    .maybeSingle();
  if (error) throw error;
  if (!account || account.status !== "passed" || !(Number(account.activation_fee) > 0)) throw new ActivationError("This account is not waiting for an activation fee.");

  const { data: next, error: nextError } = await supabaseAdmin.from("trading_accounts").select("id").eq("previous_account_id", account.id).limit(1);
  if (nextError) throw nextError;
  if (next?.length) throw new ActivationError("This account is already activated.");

  if (opts.ticketId) {
    const { data: ticket } = await supabaseAdmin.from("support_tickets").select("user_id").eq("id", opts.ticketId).maybeSingle();
    if (!ticket) throw new ActivationError("Ticket not found", 404);
    if (ticket.user_id !== account.user_id) throw new ActivationError("This account belongs to a different trader than the ticket.");
  }

  const until = new Date(Date.now() + hours * 3600_000).toISOString();
  const reopened = windowClosed(account.activation_due_at);
  const { data: moved, error: moveError } = await supabaseAdmin
    .from("trading_accounts")
    .update({ activation_due_at: until })
    .eq("id", account.id)
    .eq("status", "passed")
    .select("id");
  if (moveError) throw moveError;
  if (!moved?.length) throw new ActivationError("The account changed while reopening. Refresh and try again.", 409);

  const pending: PendingActivation = {
    id: account.id,
    starting_balance: Number(account.starting_balance),
    activation_fee: Number(account.activation_fee),
    activation_due_at: until,
  };

  // the window has moved; a message that fails to save is reported back, not thrown
  let messaged: ReopenResult["messaged"] = null;
  if (opts.ticketId) {
    const { error: replyError } = await supabaseAdmin
      .from("ticket_messages")
      .insert({ ticket_id: opts.ticketId, sender_id: opts.admin.user.id, sender_role: "admin", message: reopenReply(pending, until, hours, reopened) });
    if (!replyError) messaged = "ticket";
  } else if (account.user_id) {
    const { title, body } = reopenNotification(pending, until, reopened);
    const { error: notifyError } = await supabaseAdmin
      .from("user_notifications")
      .insert({ user_id: account.user_id, type: "activation_reopened", title, body, link: `/dashboard/account/${account.id}` });
    if (!notifyError) messaged = "notification";
  }

  await logAudit({
    adminId: opts.admin.user.id,
    adminEmail: opts.admin.email,
    action: "activation_extended",
    entityType: "trading_account",
    entityId: account.id,
    oldValue: { activation_due_at: account.activation_due_at },
    newValue: { hours, activation_due_at: until, messaged, ticket_id: opts.ticketId ?? null },
    request: opts.request,
  });

  return { until, reopened, messaged };
}
