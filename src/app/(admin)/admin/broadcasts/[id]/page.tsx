import { notFound } from "next/navigation";
import { isUuid } from "@/lib/certificates/types";
import {
  broadcastAdminPage, getBroadcastCouponOptions, getBroadcastDraft, getBroadcastStats, isBroadcastExpired, signBroadcastImage,
} from "@/lib/broadcasts-server";
import { BroadcastEditor } from "./BroadcastEditor";

export default async function BroadcastPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await broadcastAdminPage();
  const canPublish = admin.role === "super_admin";
  const { id } = await params;
  if (id === "new") {
    const couponOptions = await getBroadcastCouponOptions();
    return <BroadcastEditor record={null} imageUrl={null} couponOptions={couponOptions} canPublish={canPublish} />;
  }
  if (!isUuid(id)) notFound();
  const record = await getBroadcastDraft(id, admin);
  if (!record) notFound();
  const [imageUrl, couponOptions, stats] = await Promise.all([
    signBroadcastImage(record.image_path),
    getBroadcastCouponOptions(),
    canPublish ? getBroadcastStats(record) : undefined,
  ]);
  const expired = isBroadcastExpired(record.expires_at);
  return <BroadcastEditor key={`${record.id}:${record.revision}`} record={record} imageUrl={imageUrl}
    couponOptions={couponOptions} canPublish={canPublish} stats={stats} expired={expired} />;
}
