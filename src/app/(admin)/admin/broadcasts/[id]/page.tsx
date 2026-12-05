import { notFound } from "next/navigation";
import { isUuid } from "@/lib/certificates/types";
import { broadcastOwnerPage, getBroadcastDraft, isBroadcastExpired, signBroadcastImage } from "@/lib/broadcasts-server";
import { BroadcastEditor } from "./BroadcastEditor";

export default async function BroadcastPage({ params }: { params: Promise<{ id: string }> }) {
  await broadcastOwnerPage();
  const { id } = await params;
  if (id === "new") return <BroadcastEditor record={null} imageUrl={null} />;
  if (!isUuid(id)) notFound();
  const record = await getBroadcastDraft(id);
  if (!record) notFound();
  const imageUrl = await signBroadcastImage(record.image_path);
  const expired = isBroadcastExpired(record.expires_at);
  return <BroadcastEditor key={`${record.id}:${record.revision}`} record={record} imageUrl={imageUrl} expired={expired} />;
}
