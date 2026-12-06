import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import Link from "@/components/IntentLink";
import { BroadcastMessage } from "@/components/dashboard/BroadcastMessage";
import { ANNOUNCEMENTS_PATH } from "@/lib/broadcasts";
import { announcementReader, signBroadcastImage } from "@/lib/broadcasts-server";
import { isUuid } from "@/lib/certificates/types";
import { MarkAnnouncementRead } from "./MarkAnnouncementRead";

export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const reader = await announcementReader();
  const { data, error } = await reader.from("broadcasts")
    .select("title,body,cta_label,cta_url,coupon_id,image_path,image_alt,pinned,expires_at,visible_at,broadcast_reads(read_at)")
    .eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this announcement.");
  if (!data) notFound();
  const imageUrl = await signBroadcastImage(data.image_path);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={ANNOUNCEMENTS_PATH} prefetch={false}
        className="mb-4 inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--g-muted-ink)] hover:text-[var(--g-ink)]">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> All announcements
      </Link>
      <BroadcastMessage
        content={data}
        imageUrl={imageUrl}
        publishedAt={data.visible_at}
        clickAction={`/api/announcements/${id}/click`}
        hasCouponOffer={Boolean(data.coupon_id)}
      />
      {data.image_path && !imageUrl && <p className="mt-2 text-sm text-[var(--g-muted-ink)]">The image is temporarily unavailable.</p>}
      {data.broadcast_reads.length === 0 && <MarkAnnouncementRead id={id} />}
    </div>
  );
}
