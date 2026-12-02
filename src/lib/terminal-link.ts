/**
 * Where traders trade. TPP Terminal is our own web terminal on its own subdomain; it signs traders in
 * with the website's session (one login cookie on the parent domain), so there is no separate
 * MetaTrader-style login or password. Safe to import from client components.
 */
export const TERMINAL_URL = (process.env.NEXT_PUBLIC_TERMINAL_URL || "https://trade.thepeopleprop.live").replace(/\/+$/, "");

/** The terminal's address without the scheme, as traders type it. */
export const TERMINAL_HOST = TERMINAL_URL.replace(/^https?:\/\//, "");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Link for an "Open terminal" button. It goes through /go/terminal on the website, which checks the
 * session first: a trader whose login has expired signs in here (Google included) and lands in the
 * terminal, instead of on the terminal's email-and-password form.
 */
export function terminalLink(accountId?: string | null): string {
  return accountId && UUID.test(accountId) ? `/go/terminal?accountId=${accountId}` : "/go/terminal";
}

/** The terminal itself, opened on one account when an id is given. */
export function terminalAddress(accountId?: string | null): string {
  return accountId && UUID.test(accountId) ? `${TERMINAL_URL}/?accountId=${accountId}` : `${TERMINAL_URL}/`;
}
