import { ArrowUpRight, Megaphone, Pin, Plus } from "lucide-react";
import Link from "@/components/IntentLink";
import { Chip, Empty, PageTitle, Panel, btn } from "@/components/dashboard/glass";
import { BroadcastPagination } from "@/components/dashboard/broadcast-parts";
import { BROADCASTS_PATH, announcementDate, broadcastPage } from "@/lib/broadcasts";
import { broadcastAdminPage, isBroadcastExpired } from "@/lib/broadcasts-server";
import { supabaseAdmin } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { audienceLabels, formatCampaignTime, isCampaignScheduled } from "./campaign-presentation";

const PAGE_SIZE = 20;

export default async function BroadcastsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const admin = await broadcastAdminPage();
  const canPublish = admin.role === "super_admin";
  const page = broadcastPage((await searchParams).page);
  const from = (page - 1) * PAGE_SIZE;
  let query = supabaseAdmin.from("broadcasts")
    .select("id,title,status,pinned,audience,starts_at,expires_at,published_at,updated_at");
  if (!canPublish) query = query.eq("status", "draft").eq("created_by", admin.user.id);
  const { data, error } = await query
    .order("updated_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE_SIZE);
  if (error) throw new Error("Could not load broadcasts.");

  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle lead="Broadcasts" lede={canPublish
        ? "Manage offers, contests and updates for your dashboard audiences."
        : "Create and preview your drafts for a Super Admin to review."}>
        <Link href={`${BROADCASTS_PATH}/new`} className={cn(btn.lime, btn.sm)}>
          <Plus aria-hidden="true" className="h-4 w-4" /> New broadcast
        </Link>
      </PageTitle>
      <Panel className="overflow-hidden">
        {data.length ? (
          <ul className="divide-y divide-black/[0.06]">
            {data.slice(0, PAGE_SIZE).map((row) => {
              const expired = row.status === "published" && isBroadcastExpired(row.expires_at);
              const scheduled = row.status === "published" && !expired && isCampaignScheduled(row.starts_at);
              const status = expired ? "Expired" : scheduled ? "Scheduled" : row.status === "published" ? "Published" : row.status === "archived" ? "Archived" : "Draft";
              const audience = audienceLabels[row.audience as keyof typeof audienceLabels];
              return (
                <li key={row.id}>
                  <Link href={`${BROADCASTS_PATH}/${row.id}`} prefetch={false}
                    className="flex min-w-0 items-center gap-3 px-4 py-4 transition-colors hover:bg-black/[0.03] sm:px-6">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#e3eee8] text-[#1d6656]">
                      <Megaphone aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="max-w-full font-semibold text-[var(--g-ink)] [overflow-wrap:anywhere]">{row.title}</p>
                        <Chip tone={status === "Published" ? "emerald" : status === "Scheduled" ? "amber" : "neutral"}>{status}</Chip>
                        {row.pinned && <Pin aria-label="Pinned" className="h-3.5 w-3.5 shrink-0 text-[var(--g-muted-ink)]" />}
                      </div>
                      <p className="mt-1 text-[12px] text-[var(--g-muted-ink)]">
                        {audience && <>{audience} · </>}
                        {scheduled && row.starts_at
                          ? "Starts " + formatCampaignTime(row.starts_at)
                          : row.published_at ? "Published " + announcementDate(row.published_at) : "Edited " + announcementDate(row.updated_at)}
                      </p>
                    </div>
                    <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--g-muted-ink)]" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty icon={Megaphone} title={page === 1 ? (canPublish ? "No broadcasts yet" : "No drafts yet") : "No broadcasts on this page"}>
            {page === 1 && "Create a draft to start composing your first announcement."}
          </Empty>
        )}
      </Panel>
      <BroadcastPagination path={BROADCASTS_PATH} page={page} hasMore={data.length > PAGE_SIZE} />
    </div>
  );
}
