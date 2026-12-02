import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedUserId } from "@/lib/api-auth";
import { terminalAddress } from "@/lib/terminal-link";

export const dynamic = "force-dynamic";

/**
 * GET /go/terminal[?accountId=<terminal account id>] — the way into TPP Terminal.
 * Signed in: straight to the terminal, which reads the same login cookie. Signed out: the website's
 * login page (email or Google), which comes back here and then goes on to the terminal. The terminal's
 * own sign-in form only takes an email and password, which traders who joined with Google don't have.
 */
export async function GET(request: NextRequest) {
  const accountId = request.nextUrl.searchParams.get("accountId");
  const userId = await getVerifiedUserId();
  if (userId) return NextResponse.redirect(terminalAddress(accountId), 303);

  const login = new URL("/login", request.nextUrl.origin);
  const back = accountId ? `/go/terminal?accountId=${encodeURIComponent(accountId)}` : "/go/terminal";
  login.searchParams.set("redirect", back);
  return NextResponse.redirect(login, 303);
}
