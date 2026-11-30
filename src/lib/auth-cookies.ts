/**
 * Where the login cookie lives. The website and the trading terminal share one Supabase session,
 * so every auth client must write it on the parent domain (NEXT_PUBLIC_COOKIE_DOMAIN,
 * ".thepeopleprop.live" in production). A client that writes it without the domain leaves a second,
 * host-only copy next to the shared one; the browser then keeps refreshing a dead token and Supabase
 * rate-limits the logins. Pass `cookieOptions: authCookieOptions` to every createBrowserClient and
 * createServerClient. Safe to import from client components.
 */
export const COOKIE_DOMAIN = process.env.NEXT_PUBLIC_COOKIE_DOMAIN || undefined;

export const authCookieOptions = COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : undefined;
