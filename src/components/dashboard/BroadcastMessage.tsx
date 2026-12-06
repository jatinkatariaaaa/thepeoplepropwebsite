import { ArrowUpRight, Pin } from "lucide-react";
import { Chip, btn } from "./glass";
import { announcementDate, validBroadcastLink, type BroadcastContent } from "@/lib/broadcasts";
import { cn } from "@/lib/utils";

export function BroadcastMessage({
  content, imageUrl, publishedAt, preview = false, clickAction, hasCouponOffer = false,
}: {
  content: BroadcastContent;
  imageUrl: string | null;
  publishedAt?: string | null;
  preview?: boolean;
  clickAction?: string;
  hasCouponOffer?: boolean;
}) {
  const hasButton = Boolean(content.cta_label && (hasCouponOffer || (content.cta_url && validBroadcastLink(content.cta_url))));
  const ctaStyle = cn(btn.lime, "inline-flex max-w-full justify-center text-center");
  const label = <>{content.cta_label}<ArrowUpRight aria-hidden="true" className="h-4 w-4" /></>;
  return (
    <article className="g-glass-light g-hair g-hair-ink min-w-0 overflow-hidden rounded-[24px]">
      <div className="border-b border-black/5 px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
        <div className="flex flex-wrap items-center gap-2">
          {content.pinned && <Chip tone="emerald"><Pin aria-hidden="true" className="h-3 w-3" /> Pinned</Chip>}
          {publishedAt && (
            <time className="text-[12px] font-medium text-[var(--g-muted-ink)]" dateTime={publishedAt}>{announcementDate(publishedAt)}</time>
          )}
        </div>
        <h2 className="mt-2 text-[clamp(1.45rem,3vw,2.15rem)] leading-tight font-semibold tracking-[-0.035em] text-[var(--g-ink)] [overflow-wrap:anywhere]">
          {content.title || "Announcement title"}
        </h2>
      </div>
      {imageUrl && (
        // Private signed URLs and local preview blobs should go directly to the browser.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt={content.image_alt ?? ""} referrerPolicy="no-referrer" decoding="async"
          className="block max-h-[min(55vh,540px)] w-full bg-black/[0.04] object-contain" />
      )}
      <div className="p-5 sm:p-7">
        <p className="text-[14px] leading-[1.65] whitespace-pre-wrap text-[var(--g-ink)] [overflow-wrap:anywhere]">
          {content.body || "Your message will appear here."}
        </p>
        {hasButton && (preview ? (
          <span className={cn(ctaStyle, "mt-6")}>{label}</span>
        ) : clickAction && (
          <form action={clickAction} method="post" className="mt-6">
            <button type="submit" className={ctaStyle}>{label}</button>
          </form>
        ))}
      </div>
    </article>
  );
}
