import { supabaseAdmin } from "@/lib/supabase";
import { getPerkSettings, type PerkSettings } from "@/lib/settings";

/**
 * Payout rules in one place, used by the eligibility endpoint (what the
 * trader sees) and the request endpoint (what is enforced).
 */

const LIVE = ["pending", "approved", "paid", "processing"];
const money = (n: number) => Math.round(n * 100) / 100;

export interface PayoutCheck {
  accountId: string;
  terminalAccountId: string;
  programKey: string | null;
  startingBalance: number;
  balance: number;
  /** profit that can be withdrawn right now */
  profit: number;
  splitPct: number;
  /** number of this payout in the account's life: 1, 2, 3… */
  sequenceNo: number;
  onDemand: boolean;
  onDemandLeft: number;
  /** when the next request may be made, if the cycle applies and has not elapsed */
  nextEligibleAt: string | null;
  hasPending: boolean;
  openPositions: number;
  stipendBalance: number;
  feeRefund: number;
  minPayout: number;
  kycStatus: string;
  /** why a request would be refused; empty when the trader can request */
  blockers: string[];
  settings: PerkSettings;
}

const REFUNDABLE = new Set(["1-step", "2-step", "3-step"]);

export async function checkPayout(userId: string, accountRef: string): Promise<PayoutCheck> {
  const settings = await getPerkSettings();

  // Accept either the CRM account id or the terminal account id.
  const accountFields = "id, terminal_account_id, phase_group_id, program_key, profit_split";
  let { data: account } = await supabaseAdmin.from("trading_accounts").select(accountFields).eq("id", accountRef).eq("user_id", userId).maybeSingle();
  if (!account) {
    ({ data: account } = await supabaseAdmin.from("trading_accounts").select(accountFields).eq("terminal_account_id", accountRef).eq("user_id", userId).maybeSingle());
  }
  if (!account || !account.terminal_account_id) throw new Error("Account not found.");

  const { data: terminal } = await supabaseAdmin.from("accounts").select("*").eq("id", account.terminal_account_id).maybeSingle();
  if (!terminal) throw new Error("The trading account could not be loaded.");

  const groupId = account.phase_group_id || account.id;
  const { data: lineage } = await supabaseAdmin.from("trading_accounts").select("id, terminal_account_id, purchase_id").or(`phase_group_id.eq.${groupId},id.eq.${groupId}`);
  const lineageIds = (lineage ?? []).map((a) => a.id);
  const terminalIds = (lineage ?? []).map((a) => a.terminal_account_id).filter(Boolean) as string[];

  // Every payout this purchased account has ever requested, old rows included.
  const { data: history } = await supabaseAdmin
    .from("payouts")
    .select("id, status, created_at, trading_account_id, account_id")
    .eq("user_id", userId)
    .or(`trading_account_id.in.(${lineageIds.join(",")}),account_id.in.(${terminalIds.join(",")})`)
    .order("created_at", { ascending: false });
  const counted = (history ?? []).filter((p) => LIVE.includes(p.status));
  const sequenceNo = counted.length + 1;
  const onDemand = sequenceNo <= settings.onDemandPayouts;
  const last = counted[0];
  const hasPending = counted.some((p) => p.status === "pending" || p.status === "processing");

  let nextEligibleAt: string | null = null;
  if (!onDemand && last) {
    const next = new Date(new Date(last.created_at).getTime() + settings.payoutCycleDays * 86_400_000);
    if (next.getTime() > Date.now()) nextEligibleAt = next.toISOString();
  }

  const { count: openPositions } = await supabaseAdmin.from("positions").select("id", { count: "exact", head: true }).eq("account_id", terminal.id);

  const { data: accruals } = await supabaseAdmin.from("stipend_accruals").select("amount").eq("user_id", userId).eq("status", "accrued");
  const stipendBalance = money((accruals ?? []).reduce((s, a) => s + Number(a.amount), 0));

  let feeRefund = 0;
  if (sequenceNo === 1 && account.program_key && REFUNDABLE.has(account.program_key)) {
    const rootPurchaseId = (lineage ?? []).find((a) => a.id === groupId)?.purchase_id;
    if (rootPurchaseId) {
      const { data: purchase } = await supabaseAdmin.from("purchases").select("price_amount, refund_status, payment_status").eq("id", rootPurchaseId).maybeSingle();
      if (purchase && purchase.payment_status === "paid" && (purchase.refund_status ?? "none") === "none") feeRefund = money(Number(purchase.price_amount) || 0);
    }
  }

  const { data: profile } = await supabaseAdmin.from("profiles").select("kyc_status").eq("id", userId).maybeSingle();

  const profit = money(Math.max(0, Number(terminal.balance) - Number(terminal.starting_balance)));
  const splitPct = Number(account.profit_split) || 80;

  const blockers: string[] = [];
  if (terminal.phase !== "funded" || !["active", "funded"].includes(terminal.status)) blockers.push("Payouts are available on an active funded account.");
  if (hasPending) blockers.push("You already have a payout under review for this account.");
  if ((openPositions ?? 0) > 0) blockers.push("Close all open positions before requesting a payout.");
  if (profit <= 0) blockers.push("There is no profit to withdraw yet.");
  if (nextEligibleAt) blockers.push(`Your next payout can be requested on ${new Date(nextEligibleAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`);

  return {
    accountId: account.id,
    terminalAccountId: terminal.id,
    programKey: account.program_key,
    startingBalance: Number(terminal.starting_balance),
    balance: Number(terminal.balance),
    profit,
    splitPct,
    sequenceNo,
    onDemand,
    onDemandLeft: Math.max(0, settings.onDemandPayouts - counted.length),
    nextEligibleAt,
    hasPending,
    openPositions: openPositions ?? 0,
    stipendBalance,
    feeRefund,
    minPayout: settings.payoutMinAmount,
    kycStatus: profile?.kyc_status || "pending",
    blockers,
    settings,
  };
}

export interface ProfitReturn {
  /** profit the payout request took out of the account */
  owed: number;
  /** what actually went back: all of `owed`, or 0 */
  returned: number;
  /** for the admin, when something was owed and nothing went back */
  warning: string | null;
}

/**
 * Gives a rejected payout's profit back to its trading account. payout_credit only credits an
 * account that is still active or funded. For a frozen, breached or missing account it returns
 * false without an error, and nothing goes back.
 */
export async function returnRejectedPayout(payout: { account_id: string | null; gross_profit?: unknown; amount?: unknown }): Promise<ProfitReturn> {
  // Older rows stored the withdrawn amount in `amount`; newer ones keep it in gross_profit.
  const owed = Number(payout.gross_profit ?? payout.amount) || 0;
  if (owed <= 0) return { owed: 0, returned: 0, warning: null };

  const { data, error } = await supabaseAdmin.rpc("payout_credit", { p_terminal_account_id: payout.account_id, p_amount: owed });
  if (!error && data === true) return { owed, returned: owed, warning: null };

  const usd = `$${owed.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return {
    owed,
    returned: 0,
    warning: error
      ? `The ${usd} profit could not be returned to the trading account (${error.message}).`
      : `The ${usd} profit did not go back, because the trading account is no longer active or funded.`,
  };
}

/** The trader's notice for a declined payout. It says the money is back only when it went back. */
export function payoutDeclinedText(notes: string | null | undefined, returned: number): string {
  return `Your payout request was declined${notes ? `: ${notes}` : "."}${returned > 0 ? " The amount is back in your account." : ""}`;
}
