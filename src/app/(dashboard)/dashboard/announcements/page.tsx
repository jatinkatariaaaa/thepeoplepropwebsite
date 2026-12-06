import { ChevronRight, Megaphone, Pin } from "lucide-react";
import Link from "@/components/IntentLink";
import { BroadcastPagination } from "@/components/dashboard/broadcast-parts";
import { Chip, Empty, PageTitle, Panel } from "@/components/dashboard/glass";
import { ANNOUNCEMENTS_PATH, announcementDate, broadcastPage, type BroadcastSummary } from "@/lib/broadcasts";
import { announcementReader } from "@/lib/broadcasts-server";

type FeedItem = Omit<BroadcastSummary, "published_at"> & { visible_at: string; broadcast_reads: { read_at: string }[] };
const PAGE_SIZE = 15;

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const reader = await announcementReader();
  const page = broadcastPage((await searchParams).page);
  const from = (page - 1) * PAGE_SIZE;
  const { data, error } = await reader.from("broadcasts").select("id,title,summary,pinned,visible_at,broadcast_reads(read_at)")
    .order("pinned", { ascending: false })
    .order("visible_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PAGE_SIZE);
  if (error) throw new Error("Could not load announcements.");
  const items = data as FeedItem[];

  return (
    <div className="mx-auto max-w-4xl">
      <PageTitle lead="Announcements" lede="Offers, contests and updates from The People Prop." />
      {items.length ? (
        <ul className="grid gap-3">
          {items.slice(0, PAGE_SIZE).map((item) => {
            const unread = item.broadcast_reads.length === 0;
            return (
              <li key={item.id}>
                <Link href={`${ANNOUNCEMENTS_PATH}/${item.id}`} prefetch={false}
                  className="g-glass-light g-hair g-hair-ink group flex min-w-0 items-center gap-3 rounded-[24px] px-4 py-4 transition-colors hover:bg-[var(--g-emerald)]/[0.06] sm:gap-4 sm:px-5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[var(--g-emerald)]/10 text-[var(--g-emerald)] sm:h-12 sm:w-12">
                    <Megaphone aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.pinned && <Chip tone="emerald"><Pin aria-hidden="true" className="h-3 w-3" /> Pinned</Chip>}
                      {unread && <Chip tone="lime">Unread</Chip>}
                      <time dateTime={item.visible_at} className="text-[12px] text-[var(--g-muted-ink)]">{announcementDate(item.visible_at)}</time>
                    </div>
                    <h2 className="mt-1 font-semibold tracking-[-0.02em] text-[var(--g-ink)] [overflow-wrap:anywhere]">{item.title}</h2>
                    <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--g-muted-ink)] [overflow-wrap:anywhere]">{item.summary}</p>
                  </div>
                  <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--g-muted-ink)] transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <Panel><Empty icon={Megaphone} title={page === 1 ? "No announcements yet" : "No announcements on this page"} /></Panel>}
      <BroadcastPagination path={ANNOUNCEMENTS_PATH} page={page} hasMore={items.length > PAGE_SIZE} />
    </div>
  );
}
