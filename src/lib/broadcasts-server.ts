import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAdminReader, getAdminUser, requireRole } from "@/lib/admin-auth";
import { getVerifiedUserId, jsonError } from "@/lib/api-auth";
import { isUuid } from "@/lib/certificates/types";
import { isProgramKey } from "@/data/catalogue";
import { couponAppliesToAccount, type CouponAccount } from "@/lib/coupon-eligibility";
import {
  BROADCAST_ADMIN_HEADER, BROADCAST_IMAGE_LIMIT, BROADCAST_LIMITS,
  isBroadcastAudience, validBroadcastLink, type BroadcastAudience, type BroadcastCouponOption, type BroadcastDraft, type BroadcastStats,
} from "@/lib/broadcasts";
import { supabaseAdmin } from "@/lib/supabase";

const broadcastSelect = "id,title,body,image_path,image_alt,cta_label,cta_url,status,pinned,starts_at,expires_at,published_at,revision,created_by,audience,show_banner,coupon_id,offer_program_key,offer_account_size";
export const broadcastConflict = () => jsonError("This broadcast has changed. Reopen it to load the latest version.", 409);
const broadcastImages = () => supabaseAdmin.storage.from("broadcast-images");
type BroadcastAdmin = Awaited<ReturnType<typeof getAdminUser>>;

export function isBroadcastExpired(expiresAt: string | null, now = Date.now()) {
  return expiresAt !== null && Date.parse(expiresAt) <= now;
}

export async function broadcastAdminPage() {
  const owner = await getAdminReader().catch(() => null);
  if (owner?.role !== "super_admin" && owner?.role !== "marketing") redirect("/dashboard");
  return owner;
}

export async function announcementReader() {
  if (!(await getVerifiedUserId())) redirect("/login");
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll() },
  });
}

export async function signBroadcastImage(path: string | null) {
  if (!path) return null;
  const { data, error } = await broadcastImages().createSignedUrl(path, 300);
  if (error) console.error("Could not sign broadcast image:", error.message);
  return data?.signedUrl ?? null;
}

export async function withBroadcastAdmin(
  request: Request,
  action: (owner: BroadcastAdmin) => Promise<Response>,
  allowMarketing = false,
) {
  try {
    // A cross-origin form cannot set this header. The endpoint does not grant CORS access.
    if (request.method !== "GET" && request.headers.get(BROADCAST_ADMIN_HEADER) !== "1") {
      return jsonError("Invalid broadcast request.", 403);
    }
    const owner = await requireRole(request, allowMarketing ? ["super_admin", "marketing"] : ["super_admin"]);
    return await action(owner);
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return jsonError("Sign in to continue.", 401);
    if (error instanceof Error && error.message === "Forbidden") return jsonError("Super Admin access is required.", 403);
    console.error("Broadcast request failed:", error);
    return jsonError("The broadcast request could not be completed. Please try again.", 500);
  }
}

export async function getBroadcastDraft(id: string, owner: BroadcastAdmin): Promise<BroadcastDraft | null> {
  let query = supabaseAdmin.from("broadcasts").select(broadcastSelect).eq("id", id);
  if (owner.role !== "super_admin") query = query.eq("status", "draft").eq("created_by", owner.user.id);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data as BroadcastDraft | null;
}

type CampaignCoupon = {
  id: string;
  code: string;
  expires_at: string | null;
  is_active: boolean;
  max_uses: number | null;
  current_uses: number | null;
  challenge_specific: string | null;
  challenge_key: string | null;
  eligible_accounts: CouponAccount[] | null;
};
const couponFields = "id,code,expires_at,is_active,max_uses,current_uses,challenge_specific,challenge_key,eligible_accounts";

function usableCampaignCoupon(coupon: CampaignCoupon) {
  return coupon.is_active && !isBroadcastExpired(coupon.expires_at)
    && (coupon.max_uses === null || Number(coupon.current_uses ?? 0) < coupon.max_uses);
}

function campaignCouponMatches(coupon: CampaignCoupon, program: string, size: number) {
  return couponAppliesToAccount({
    programKey: coupon.challenge_specific || coupon.challenge_key || null,
    accounts: coupon.eligible_accounts ?? null,
  }, program, size);
}

export async function getBroadcastCouponOptions(): Promise<BroadcastCouponOption[]> {
  const [coupons, programs] = await Promise.all([
    supabaseAdmin.from("tpp_coupons").select(couponFields).eq("is_active", true).order("code"),
    supabaseAdmin.from("tpp_programs").select("key,short_label,tpp_program_fees(account_size)").eq("is_active", true).order("short_label"),
  ]);
  if (coupons.error) throw coupons.error;
  if (programs.error) throw programs.error;
  const accounts = programs.data.flatMap((program) => isProgramKey(program.key)
    ? program.tpp_program_fees.map(({ account_size }) => ({
      programKey: program.key, accountSize: account_size,
      label: `${program.short_label || program.key} · $${Number(account_size).toLocaleString("en-US")}`,
    })).sort((a, b) => a.accountSize - b.accountSize)
    : []);
  return (coupons.data as CampaignCoupon[]).filter(usableCampaignCoupon).flatMap((coupon) => {
    const eligible = accounts.filter(({ programKey, accountSize }) => campaignCouponMatches(coupon, programKey, accountSize));
    return eligible.length ? [{ id: coupon.id, code: coupon.code, expires_at: coupon.expires_at, accounts: eligible }] : [];
  });
}

type CampaignOffer = Pick<BroadcastDraft, "coupon_id" | "offer_program_key" | "offer_account_size" | "starts_at" | "expires_at">;

export async function checkBroadcastCoupon(campaign: CampaignOffer) {
  const { coupon_id: couponId, offer_program_key: program, offer_account_size: size, starts_at, expires_at } = campaign;
  if (!couponId) return { expiresAt: expires_at };
  if (!isUuid(couponId) || !program || !isProgramKey(program) || !size || !Number.isSafeInteger(size) || size < 1 || size > 2147483647) {
    return { error: "Choose an existing coupon and an eligible account." };
  }
  const [result, offered] = await Promise.all([
    supabaseAdmin.from("tpp_coupons").select(couponFields).eq("id", couponId).maybeSingle(),
    supabaseAdmin.from("tpp_programs").select("key,tpp_program_fees!inner(account_size)")
      .eq("key", program).eq("is_active", true).eq("tpp_program_fees.account_size", size).maybeSingle(),
  ]);
  if (result.error) throw result.error;
  if (offered.error) throw offered.error;
  const coupon = result.data as CampaignCoupon | null;
  if (!coupon || !usableCampaignCoupon(coupon)) return { error: "This coupon is no longer available. Choose another coupon or remove it." };
  if (!offered.data || !campaignCouponMatches(coupon, program, size)) {
    return { error: "This coupon cannot be used for the selected program and account size." };
  }
  if (coupon.expires_at) {
    const deadline = Date.parse(coupon.expires_at);
    if ((starts_at && Date.parse(starts_at) >= deadline) || (expires_at && Date.parse(expires_at) > deadline)) {
      return { error: "Set the campaign start and end within the coupon’s validity period." };
    }
  }
  return { expiresAt: expires_at ?? coupon.expires_at };
}

export async function getBroadcastAudienceCount(audience: BroadcastAudience) {
  const { data, error } = await supabaseAdmin.rpc("broadcast_audience_count", { p_audience: audience });
  if (error) throw error;
  if (data === null) throw new Error("Broadcast audience count unavailable");
  return Number(data);
}

export async function getBroadcastStats(broadcast: BroadcastDraft): Promise<BroadcastStats> {
  const { data, error } = await supabaseAdmin.rpc("broadcast_campaign_stats", { p_broadcast_id: broadcast.id });
  if (error) throw error;
  if (!data) throw new Error("Broadcast statistics unavailable");
  return data as BroadcastStats;
}

async function imageType(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { extension: "jpg", mime: "image/jpeg" };
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) {
    return { extension: "png", mime: "image/png" };
  }
  const header = new TextDecoder().decode(bytes);
  if (header.startsWith("RIFF") && header.slice(-4) === "WEBP") return { extension: "webp", mime: "image/webp" };
  return null;
}

export async function discardBroadcastImage(path: string | null) {
  if (!path) return;
  const { error } = await broadcastImages().remove([path]);
  if (error) console.error("Could not clean up broadcast image:", error.message);
}

export async function saveBroadcast(request: Request, admin: BroadcastAdmin, previous?: BroadcastDraft) {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return jsonError("Send the broadcast form.", 415);
  if (Number(request.headers.get("content-length")) > BROADCAST_IMAGE_LIMIT + 64 * 1024) {
    return jsonError("Images must be 3 MB or smaller.", 413);
  }
  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Unable to read the broadcast form.");
  const value = (name: string) => {
    const input = form.get(name);
    return typeof input === "string" ? input.trim() : "";
  };
  if (previous && value("revision") !== String(previous.revision)) return broadcastConflict();

  const title = value("title");
  const body = value("body");
  if (!title || title.length > BROADCAST_LIMITS.title) return jsonError("Enter a title of up to 100 characters.");
  if (previous && previous.status !== "draft" && !body) return jsonError("Enter a message.");
  if (body.length > BROADCAST_LIMITS.body) return jsonError("Keep the message to 3,000 characters or fewer.");

  const ctaLabel = value("cta_label");
  const ctaUrl = value("cta_url");
  const couponId = form.has("coupon_id") ? value("coupon_id") || null : previous?.coupon_id ?? null;
  const offerProgram = couponId ? (form.has("offer_program_key") ? value("offer_program_key") : previous?.offer_program_key) || null : null;
  const offerSize = couponId ? (form.has("offer_account_size") ? Number(value("offer_account_size")) : previous?.offer_account_size) ?? null : null;
  if (couponId && (!ctaLabel || ctaLabel.length > BROADCAST_LIMITS.label)) {
    return jsonError("Enter button text for the coupon offer.");
  }
  if (!couponId && (ctaLabel || ctaUrl) && (!ctaLabel || ctaLabel.length > BROADCAST_LIMITS.label ||
    ctaUrl.length > BROADCAST_LIMITS.url || !validBroadcastLink(ctaUrl))) {
    return jsonError("Enter button text and a website path or HTTPS link.");
  }

  const audience = value("audience") || previous?.audience || "all";
  if (!isBroadcastAudience(audience)) return jsonError("Choose a valid audience.");
  const start = form.has("starts_at") ? value("starts_at") : previous?.starts_at ?? "";
  const expires = value("expires_at");
  if ((start && !Number.isFinite(Date.parse(start))) || (expires && !Number.isFinite(Date.parse(expires)))) {
    return jsonError("Choose a valid start and end time.");
  }
  if (start && expires && Date.parse(expires) <= Date.parse(start)) return jsonError("Choose an end time after the start time.");
  const campaign = {
    starts_at: start ? new Date(start).toISOString() : null,
    expires_at: expires ? new Date(expires).toISOString() : null,
    coupon_id: couponId, offer_program_key: offerProgram, offer_account_size: offerSize,
  };
  const existingOffer = previous && couponId === previous.coupon_id && offerProgram === previous.offer_program_key
    && offerSize === previous.offer_account_size
    && campaign.starts_at === (previous.starts_at ? new Date(previous.starts_at).toISOString() : null)
    && campaign.expires_at === (previous.expires_at ? new Date(previous.expires_at).toISOString() : null);
  // An expired or retired coupon should not prevent edits to the rest of the message.
  // Publishing and edits to the offer or schedule always revalidate the coupon.
  const couponCheck = existingOffer ? { expiresAt: campaign.expires_at } : await checkBroadcastCoupon(campaign);
  if (couponCheck.error) return jsonError(couponCheck.error);

  const upload = form.get("image");
  const file = upload && typeof upload !== "string" ? upload : null;
  const remove = value("remove_image") === "true";
  const imageAlt = value("image_alt");
  const hasImage = Boolean(file || (previous?.image_path && !remove));
  if (hasImage && (!imageAlt || imageAlt.length > BROADCAST_LIMITS.alt)) {
    return jsonError("Describe the image in up to 160 characters.");
  }

  const id = previous?.id ?? crypto.randomUUID();
  let newImagePath: string | null = null;
  if (file) {
    if (file.size > BROADCAST_IMAGE_LIMIT) return jsonError("Images must be 3 MB or smaller.", 413);
    const type = await imageType(file);
    if (!type) return jsonError("Choose a JPG, PNG or WebP image.", 415);
    newImagePath = `${id}/${crypto.randomUUID()}.${type.extension}`;
    const image = file.slice(0, file.size, type.mime);
    const { error } = await broadcastImages().upload(newImagePath, image, { contentType: type.mime });
    if (error) throw error;
  }

  const oldImagePath = previous?.image_path ?? null;
  const fields = {
    title, body,
    image_path: newImagePath ?? (remove ? null : oldImagePath),
    image_alt: hasImage ? imageAlt : null,
    cta_label: ctaLabel || null,
    cta_url: couponId ? null : ctaUrl || null,
    pinned: value("pinned") === "true",
    ...campaign,
    audience,
    expires_at: couponCheck.expiresAt,
    show_banner: form.has("show_banner") ? value("show_banner") === "true" : previous?.show_banner ?? false,
  };

  let write = previous
    ? supabaseAdmin.from("broadcasts").update({ ...fields, revision: previous.revision + 1, updated_at: new Date().toISOString() })
      .eq("id", id).eq("revision", previous.revision).eq("status", previous.status)
    : supabaseAdmin.from("broadcasts").insert({ ...fields, id, created_by: admin.user.id });
  if (previous && admin.role === "marketing") write = write.eq("created_by", admin.user.id).eq("status", "draft");
  const { data, error } = await write.select("id").maybeSingle();
  if (error) throw error; // A transport error can be ambiguous, so leave the uploaded asset intact.
  if (!data) {
    await discardBroadcastImage(newImagePath);
    return broadcastConflict();
  }
  if (oldImagePath !== fields.image_path) await discardBroadcastImage(oldImagePath);
  return Response.json({ id }, { status: previous ? 200 : 201 });
}

export async function duplicateBroadcast(source: BroadcastDraft, authorId: string) {
  const id = crypto.randomUUID();
  const { image_path, image_alt, title, body, cta_label, cta_url, audience, coupon_id, offer_program_key, offer_account_size } = source;
  const copyPath = image_path ? `${id}/${image_path.split("/").at(-1)}` : null;
  if (image_path && copyPath) {
    const { error } = await broadcastImages().copy(image_path, copyPath);
    if (error) throw error;
  }
  const { error } = await supabaseAdmin.from("broadcasts").insert({
    id, title, body, image_path: copyPath, image_alt, cta_label, cta_url, created_by: authorId,
    audience, coupon_id, offer_program_key, offer_account_size,
  });
  if (error) throw error;
  return Response.json({ id }, { status: 201 });
}
