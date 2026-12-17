import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { settleReferralInProxy } from "@/lib/referral-proxy";
import { DEMO_READ_ONLY_MESSAGE } from "@/lib/admin-demo";
import { supabaseAdmin } from "@/lib/supabase";

// The marketing pages render the same content for everyone. Session refresh can
// wait until an authenticated screen or auth-aware API is requested. The matcher
// below already keeps the proxy off these pages; this check stays as a guard.
const PUBLIC_SECTIONS = new Set([
  "", "about", "aml-policy", "blog", "careers", "challenges", "contact",
  "contest", "cookie", "faqs", "heatmap", "help", "leaderboard", "payout-policy",
  "press", "privacy", "refund-policy", "reviews", "risk-disclosure", "rules",
  "status", "terms", "tools", "v2", "verify",
]);

export async function proxy(request: NextRequest) {
  const { response, userId } = await refreshSession(request);
  const demoBlock = await refuseDemoWrite(request, userId);
  if (demoBlock) return demoBlock;
  try {
    await settleReferralInProxy(request, response, userId);
  } catch (error) {
    console.error("Referral cookie step failed:", error);
  }
  return clearHostOnlyAuthCookies(request, response);
}

/**
 * Second lock for read-only demo logins (admin_demo_access). Every admin API route already refuses a demo
 * viewer for anything but GET and HEAD (getAdminUser); this refuses it here too, before any route runs.
 * Only non-GET requests to /api/admin from a signed-in user pay for the lookup. A failed lookup lets the
 * request on to the route, whose own check still applies.
 */
async function refuseDemoWrite(request: NextRequest, userId: string | null): Promise<NextResponse | null> {
  if (!userId || !request.nextUrl.pathname.startsWith("/api/admin/")) return null;
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return null;
  const demo = await supabaseAdmin.from("admin_demo_access").select("user_id")
    .eq("user_id", userId).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (demo.error || !demo.data) return null;
  // An account that is also a real admin keeps its admin rights.
  const role = await supabaseAdmin.from("admin_roles").select("user_id").eq("user_id", userId).maybeSingle();
  if (role.error || role.data) return null;
  return NextResponse.json({ error: DEMO_READ_ONLY_MESSAGE }, { status: 403 });
}

/** Marks a browser whose host-only login cookies were already cleared. */
const SCOPE_MARK = "tpp_auth_scope";

/**
 * After the move to a new Vercel team (2026-11-30) the site ran for a few hours without
 * NEXT_PUBLIC_COOKIE_DOMAIN and wrote the login cookie for www.thepeopleprop.live only. Next to the
 * shared .thepeopleprop.live cookie that copy makes the browser refresh a dead token in a loop
 * ("Refresh Token Not Found", then Supabase rate-limits the logins). Once per browser, expire every
 * host-only sb-* cookie; the shared cookie is a separate cookie (it has a Domain) and stays.
 */
function clearHostOnlyAuthCookies(request: NextRequest, response: NextResponse) {
  const domain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;
  if (!domain || request.cookies.has(SCOPE_MARK)) return response;
  const names = new Set(request.cookies.getAll().map((c) => c.name).filter((n) => n.startsWith("sb-")));
  // set the mark first: cookies.set rewrites the Set-Cookie headers, the raw ones below must come after
  response.cookies.set(SCOPE_MARK, "1", { domain, path: "/", maxAge: 60 * 60 * 24 * 400, sameSite: "lax", secure: true, httpOnly: true });
  for (const name of names) response.headers.append("set-cookie", `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`);
  return response;
}

async function refreshSession(request: NextRequest): Promise<{ response: NextResponse; userId: string | null }> {
  const path = request.nextUrl.pathname;
  if (PUBLIC_SECTIONS.has(path.split("/")[1]) || path === "/api/programs") {
    return { response: NextResponse.next(), userId: null };
  }

  let supabaseResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // If Supabase env vars are not configured (e.g. preview environment),
  // skip auth checks so public pages still render.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return { response: supabaseResponse, userId: null };
  }

  const cookieDomain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;
  const cookieOptions = cookieDomain ? { domain: cookieDomain } : undefined;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, cookieDomain ? { ...options, domain: cookieDomain } : options)
          );
        },
      },
      cookieOptions,
    }
  );

  // Verify the session here without a round trip to Supabase Auth: getClaims checks the access token's
  // ES256 signature against the project's published signing key (cached in memory) and its expiry. An
  // expired token is refreshed exactly as before, which keeps the cookies fresh for pages and API routes.
  // Routes that move money or grant access still confirm the session with Auth (getUser) themselves.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;
  const userId = typeof user?.sub === 'string' ? user.sub : null;

  // If the user is not signed in and the current path is under /dashboard or /admin
  if (!user && (request.nextUrl.pathname.startsWith('/dashboard') || request.nextUrl.pathname.startsWith('/admin'))) {
    // Redirect the user to the login page
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('redirect', request.nextUrl.pathname);
    return { response: NextResponse.redirect(url), userId };
  }

  // If the user is signed in and on the login/signup pages, send them on: to the ?redirect= path when it
  // is one of ours (for example /go/terminal from the terminal's "Continue with Google"), else the dashboard
  if (user && (request.nextUrl.pathname === '/login' || request.nextUrl.pathname === '/signup')) {
    const wanted = request.nextUrl.searchParams.get('redirect') ?? '';
    const target = /^\/(?![\/\\])/.test(wanted) ? new URL(wanted, request.nextUrl.origin) : new URL('/dashboard', request.nextUrl.origin);
    return { response: NextResponse.redirect(target.origin === request.nextUrl.origin ? target : new URL('/dashboard', request.nextUrl.origin)), userId };
  }

  return { response: supabaseResponse, userId };
}

export const config = {
  // Only the routes where the proxy does something:
  // - the signed-in areas (sent to /login when signed out);
  // - /login and /signup (signed-in visitors go to the dashboard, or to their ?redirect= path);
  // - the auth flows and /go/terminal;
  // - the profile step (its Server Function posts to /complete-profile);
  // - the API routes that act for a signed-in user, whose session cookie it keeps fresh.
  // Every other route never reads the session: the public pages (all static), the referral links, public
  // data, certificate images, webhooks and cron. Until 2026-11 each of their requests still paid for a
  // proxy run, and proxy runs were most of the team's Vercel Active CPU.
  matcher: [
    '/dashboard/:path*',
    '/admin/:path*',
    '/partner-desk/:path*',
    '/login',
    '/signup',
    '/complete-profile',
    '/auth/:path*',
    // the hand-over to the terminal: the session is refreshed before the terminal reads it
    '/go/:path*',
    '/api/((?!programs$|status$|certificate/|nowpayments-ipn$|terminal-webhook$|cron/).*)',
  ],
};
