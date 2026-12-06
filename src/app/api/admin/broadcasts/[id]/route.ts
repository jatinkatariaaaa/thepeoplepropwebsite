import { logAudit } from "@/lib/admin-auth";
import { jsonError } from "@/lib/api-auth";
import {
  broadcastConflict, checkBroadcastCoupon, discardBroadcastImage, duplicateBroadcast, getBroadcastAudienceCount,
  getBroadcastDraft, isBroadcastExpired, saveBroadcast, withBroadcastAdmin,
} from "@/lib/broadcasts-server";
import { isUuid } from "@/lib/certificates/types";
import { supabaseAdmin } from "@/lib/supabase";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return withBroadcastAdmin(request, async (owner) => {
    const record = isUuid(id) ? await getBroadcastDraft(id, owner) : null;
    if (!record) return jsonError("Broadcast not found.", 404);
    if (record.status !== "draft") return broadcastConflict();
    if (!record.body.trim()) return jsonError("Enter a message before publishing.");
    if (isBroadcastExpired(record.expires_at)) return jsonError("Choose a future end date before publishing.");
    const coupon = await checkBroadcastCoupon(record);
    if (coupon.error) return jsonError(coupon.error);
    const audience = await getBroadcastAudienceCount(record.audience);
    return Response.json({ audience, revision: record.revision }, { headers: { "Cache-Control": "private, no-store" } });
  });
}

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  return withBroadcastAdmin(request, async (owner) => {
    const previous = isUuid(id) ? await getBroadcastDraft(id, owner) : null;
    if (!previous) return jsonError("Broadcast not found.", 404);
    const response = await saveBroadcast(request, owner, previous);
    if (response.ok) {
      await logAudit({
        adminId: owner.user.id, adminEmail: owner.email, request, action: "edit_broadcast",
        entityType: "broadcast", entityId: id, oldValue: { status: previous.status, revision: previous.revision },
        newValue: { status: previous.status, revision: previous.revision + 1 },
      });
    }
    return response;
  }, true);
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return withBroadcastAdmin(request, async (owner) => {
    if (!request.headers.get("content-type")?.startsWith("application/json")) return jsonError("Send a JSON request.", 415);
    const payload = await request.json().catch(() => null);
    const action = payload?.action;
    if (action !== "publish" && action !== "archive" && action !== "duplicate" && action !== "delete") {
      return jsonError("Choose a valid action.");
    }
    const record = isUuid(id) ? await getBroadcastDraft(id, owner) : null;
    if (!record) return jsonError("Broadcast not found.", 404);
    if (payload.revision !== record.revision) return broadcastConflict();
    if (action === "duplicate") return duplicateBroadcast(record, owner.user.id);
    if (action === "delete") {
      const { data, error } = await supabaseAdmin.from("broadcasts").delete()
        .eq("id", id).eq("revision", record.revision).select("id,image_path").maybeSingle();
      if (error) throw error;
      if (!data) return broadcastConflict();
      // Once the row is gone, a new edit cannot reference this image.
      await discardBroadcastImage(data.image_path);
      await logAudit({
        adminId: owner.user.id, adminEmail: owner.email, request, action: "delete_broadcast",
        entityType: "broadcast", entityId: id, oldValue: { status: record.status, revision: record.revision },
      });
      return Response.json({ id });
    }

    const publishing = action === "publish";
    const requiredStatus = publishing ? "draft" : "published";
    if (record.status !== requiredStatus) return broadcastConflict();
    if (publishing && !record.body.trim()) return jsonError("Enter a message before publishing.");
    const now = new Date();
    if (publishing && isBroadcastExpired(record.expires_at, now.getTime())) {
      return jsonError("Choose a future end date before publishing.");
    }
    const coupon = publishing ? await checkBroadcastCoupon(record) : { expiresAt: record.expires_at };
    if (coupon.error) return jsonError(coupon.error);
    const status = publishing ? "published" : "archived";
    const { data, error } = await supabaseAdmin.from("broadcasts").update({
      status,
      published_at: publishing ? now.toISOString() : record.published_at,
      expires_at: coupon.expiresAt,
      updated_at: now.toISOString(),
      revision: record.revision + 1,
    }).eq("id", id).eq("revision", record.revision).eq("status", requiredStatus).select("id").maybeSingle();
    if (error) throw error;
    if (!data) return broadcastConflict();
    await logAudit({
      adminId: owner.user.id, adminEmail: owner.email, request, action: `${action}_broadcast`,
      entityType: "broadcast", entityId: id, oldValue: { status: requiredStatus }, newValue: { status, title: record.title },
    });
    return Response.json({ id });
  });
}
