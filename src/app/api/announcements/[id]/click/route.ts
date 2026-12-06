import { getVerifiedUserId, jsonError } from "@/lib/api-auth";
import { ANNOUNCEMENTS_PATH, validBroadcastLink } from "@/lib/broadcasts";
import { announcementReader } from "@/lib/broadcasts-server";
import { isUuid } from "@/lib/certificates/types";
import { siteUrl } from "@/lib/checkout";

const checkoutPath = "/dashboard/new-challenge";

const seeOther = (destination: URL) => new Response(null, {
  status: 303,
  headers: { Location: destination.href, "Cache-Control": "private, no-store" },
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestUrl = new URL(request.url);
  const host = request.headers.get("host")?.toLowerCase() ?? requestUrl.host;
  const forwardedProtocol = request.headers.get("x-forwarded-proto");
  const protocol = forwardedProtocol === "https" || forwardedProtocol === "http" ? forwardedProtocol : requestUrl.protocol.slice(0, -1);
  const origin = `${protocol}://${host}`;
  // Next.js may construct request.url with its internal hostname. Use the incoming host for redirects.
  if (request.headers.get("origin") !== origin) return jsonError("Invalid announcement request.", 403);
  const url = new URL(origin);
  const { id } = await params;
  const announcements = new URL(ANNOUNCEMENTS_PATH, url);
  if (!isUuid(id)) return seeOther(announcements);
  if (!(await getVerifiedUserId())) {
    const login = new URL("/login", url);
    login.searchParams.set("redirect", `${ANNOUNCEMENTS_PATH}/${id}`);
    return seeOther(login);
  }

  const reader = await announcementReader();
  const { data: offer, error } = await reader.from("broadcasts")
    .select("cta_url,coupon_id,offer_program_key,offer_account_size")
    .eq("id", id)
    .maybeSingle();
  if (error) console.error("Could not resolve campaign link:", error.message);
  if (!offer) return seeOther(announcements);

  let destination: URL;
  if (offer.coupon_id && offer.offer_program_key && offer.offer_account_size) {
    destination = new URL(checkoutPath, url);
    destination.searchParams.set("program", offer.offer_program_key);
    destination.searchParams.set("size", String(offer.offer_account_size));
    destination.searchParams.set("campaign", id);
  } else if (offer.cta_url && validBroadcastLink(offer.cta_url)) {
    destination = new URL(offer.cta_url, url);
    const local = destination.origin === url.origin || destination.origin === new URL(siteUrl()).origin;
    if (local && destination.pathname.replace(/\/$/, "") === checkoutPath) destination.searchParams.set("campaign", id);
  } else {
    return seeOther(announcements);
  }

  const { data: clicked, error: clickError } = await reader.rpc("record_broadcast_click", { p_broadcast_id: id });
  if (clickError) {
    // The visible announcement already authorized this destination. Tracking should not break a valid link.
    console.error("Could not record campaign link click:", clickError.message);
  } else if (clicked !== true) {
    return seeOther(announcements);
  }
  return seeOther(destination);
}
