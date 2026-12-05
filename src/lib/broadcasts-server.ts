import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAdminUser, requireRole } from "@/lib/admin-auth";
import { getVerifiedUserId, jsonError } from "@/lib/api-auth";
import {
  BROADCAST_ADMIN_HEADER, BROADCAST_IMAGE_LIMIT, BROADCAST_LIMITS,
  validBroadcastLink, type BroadcastDraft,
} from "@/lib/broadcasts";
import { supabaseAdmin } from "@/lib/supabase";

export const broadcastSelect = "id,title,body,image_path,image_alt,cta_label,cta_url,status,pinned,expires_at,published_at,revision";
export const broadcastConflict = () => jsonError("This broadcast has changed. Reopen it to load the latest version.", 409);
export const broadcastImages = () => supabaseAdmin.storage.from("broadcast-images");

export function isBroadcastExpired(expiresAt: string | null, now = Date.now()) {
  return expiresAt !== null && Date.parse(expiresAt) <= now;
}

export async function broadcastOwnerPage() {
  const owner = await getAdminUser().catch(() => null);
  if (owner?.role !== "super_admin") redirect("/dashboard");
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

export async function withBroadcastOwner(
  request: Request,
  action: (owner: Awaited<ReturnType<typeof requireRole>>) => Promise<Response>,
) {
  try {
    // A cross-origin form cannot set this header. The endpoint does not grant CORS access.
    if (request.method !== "GET" && request.headers.get(BROADCAST_ADMIN_HEADER) !== "1") {
      return jsonError("Invalid broadcast request.", 403);
    }
    const owner = await requireRole(request, ["super_admin"]);
    return await action(owner);
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") return jsonError("Sign in to continue.", 401);
    if (error instanceof Error && error.message === "Forbidden") return jsonError("Super Admin access is required.", 403);
    console.error("Broadcast request failed:", error);
    return jsonError("The broadcast request could not be completed. Please try again.", 500);
  }
}

export async function getBroadcastDraft(id: string): Promise<BroadcastDraft | null> {
  const { data, error } = await supabaseAdmin.from("broadcasts").select(broadcastSelect).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as BroadcastDraft | null;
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

export async function saveBroadcast(request: Request, authorId: string, previous?: BroadcastDraft) {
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
  if ((ctaLabel || ctaUrl) && (!ctaLabel || ctaLabel.length > BROADCAST_LIMITS.label ||
    ctaUrl.length > BROADCAST_LIMITS.url || !validBroadcastLink(ctaUrl))) {
    return jsonError("Enter button text and a website path or HTTPS link.");
  }

  const expires = value("expires_at");
  if (expires && !Number.isFinite(Date.parse(expires))) return jsonError("Choose a valid end date and time.");
  const expiresAt = expires ? new Date(expires).toISOString() : null;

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
    cta_url: ctaUrl || null,
    pinned: value("pinned") === "true",
    expires_at: expiresAt,
  };

  const write = previous
    ? supabaseAdmin.from("broadcasts").update({ ...fields, revision: previous.revision + 1, updated_at: new Date().toISOString() })
      .eq("id", id).eq("revision", previous.revision).eq("status", previous.status)
    : supabaseAdmin.from("broadcasts").insert({ ...fields, id, created_by: authorId });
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
  const { image_path, image_alt, title, body, cta_label, cta_url } = source;
  const copyPath = image_path ? `${id}/${image_path.split("/").at(-1)}` : null;
  if (image_path && copyPath) {
    const { error } = await broadcastImages().copy(image_path, copyPath);
    if (error) throw error;
  }
  const { error } = await supabaseAdmin.from("broadcasts").insert({
    id, title, body, image_path: copyPath, image_alt, cta_label, cta_url, created_by: authorId,
  });
  if (error) throw error;
  return Response.json({ id }, { status: 201 });
}
