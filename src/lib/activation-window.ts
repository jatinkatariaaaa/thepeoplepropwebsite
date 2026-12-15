/**
 * The window a trader has to pay the Access fee after passing, as staff and traders read it.
 * Pure helpers, safe to import on the client. Times are stated in UTC, like everywhere on the site.
 */

/** A passed Access account still waiting for its fee. */
export type PendingActivation = {
  id: string;
  starting_balance: number;
  activation_fee: number;
  activation_due_at: string | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "17 December 2026, 15:20 UTC" */
export function utcStamp(iso: string) {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export const usd = (n: number) => `$${Number(n).toLocaleString("en-US")}`;

/** How traders see the account: the dashboard shows the first 8 characters of its id. */
export const accountRef = (id: string) => `#${id.slice(0, 8)}`;

export const windowClosed = (dueAt: string | null, now = Date.now()) => dueAt !== null && new Date(dueAt).getTime() < now;

/** The support reply sent when staff reopen (or lengthen) the window from a ticket. */
export function reopenReply(account: PendingActivation, until: string, hours: number, reopened: boolean) {
  const ref = accountRef(account.id);
  return [
    "Hi,",
    "",
    `Your activation window for account ${ref} (${usd(account.starting_balance)}) ${reopened ? "is open again" : "has been extended"}. You have until ${utcStamp(until)} to activate it.`,
    "",
    `To activate: open your dashboard, go to account ${ref} and click "Pay ${usd(account.activation_fee)}" in the "You passed. Activate your funded account" box. Once the payment is confirmed, your funded account is created automatically and will show on your dashboard.`,
    "",
    `This extension is for ${hours} hours only, so please complete the payment before the time above.`,
    "",
    "Best regards,",
    "TPP Support",
  ].join("\n");
}

/** The dashboard notification sent when the window is reopened without a ticket. */
export function reopenNotification(account: PendingActivation, until: string, reopened: boolean) {
  return {
    title: reopened ? "Your activation window is open again" : "Your activation window was extended",
    body: `Pay the ${usd(account.activation_fee)} account fee by ${utcStamp(until)} to receive your ${usd(account.starting_balance)} funded account.`,
  };
}
