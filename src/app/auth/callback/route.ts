import { NextResponse, after } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { activePartnerLink, partnerCookie, readVisit } from '@/lib/partner-referral';
import { forgetReferralCookies, settlePendingReward, settleReferralCookie } from '@/lib/referrals';
import { DEVICE_COOKIE, DEVICE_COOKIE_OPTIONS, isDeviceId, newDeviceId, readSignal, recordAccountSignal } from '@/lib/network-signal';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  // "next" may only be a path on this site: "@evil.com" or "//evil.com" would turn the redirect into an outside URL.
  // The Google button always asks for next=/dashboard (the address must match Supabase's allow-list);
  // another destination, such as /go/terminal, comes in the short-lived tpp_next cookie.
  const cookieStore = await cookies();
  const carried = cookieStore.get('tpp_next')?.value;
  if (carried) cookieStore.delete('tpp_next');
  let wanted = searchParams.get('next') ?? '';
  if (carried && (!wanted || wanted === '/dashboard')) {
    try {
      wanted = decodeURIComponent(carried);
    } catch {
      // a broken cookie value: keep the address's own next
    }
  }
  const next = /^\/(?![\/\\])/.test(wanted) ? wanted : '/dashboard';

  if (code) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
          set(name: string, value: string, options: CookieOptions) {
            const cookieDomain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;
            cookieStore.set({ name, value, ...options, ...(cookieDomain && { domain: cookieDomain }) });
          },
          remove(name: string, options: CookieOptions) {
            const cookieDomain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;
            cookieStore.delete({ name, ...options, ...(cookieDomain && { domain: cookieDomain }) });
          },
        },
      }
    );
    const { error, data } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Record who referred a brand-new account (Google sign-ups carry no metadata), then forget the link.
      // First touch wins: partner links never replace an earlier referral link, so a live partner visit
      // in the cookies came first and /auth/partner-referral decides this account instead.
      if (data?.session?.user) {
        let referrer: string | null = null;
        try {
          const visit = readVisit(cookieStore.get(partnerCookie)?.value);
          if (visit && (await activePartnerLink(visit.code))) forgetReferralCookies(cookieStore);
          else referrer = await settleReferralCookie(data.session.user.id, cookieStore);
        } catch (e) {
          console.error('Referral recording error:', e);
        }
        // Where this login or sign-up came from (connection and browser). For a brand-new referred
        // account this is its sign-up network, which the contest checks; it runs after the referral
        // is recorded above. It never blocks the login.
        let device = cookieStore.get(DEVICE_COOKIE)?.value;
        if (!isDeviceId(device)) {
          device = newDeviceId();
          cookieStore.set(DEVICE_COOKIE, device, DEVICE_COOKIE_OPTIONS);
        }
        await recordAccountSignal(data.session.user.id, readSignal(request.headers, device));
        // This sign-up may be the one that takes the referrer to the contest target: their free account
        // is granted and created now, after this response, with no claim to press.
        if (referrer) after(() => settlePendingReward(referrer));
      }
      if (cookieStore.has(partnerCookie)) {
        // The session has already been exchanged. A transient error on the next
        // step can now be retried without replaying the one-time OAuth code.
        const finish = new URL('/auth/partner-referral', origin);
        finish.searchParams.set('next', next);
        return NextResponse.redirect(finish);
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // return the user to an error page with instructions
  return NextResponse.redirect(`${origin}/login?error=Could not authenticate with Google`);
}
