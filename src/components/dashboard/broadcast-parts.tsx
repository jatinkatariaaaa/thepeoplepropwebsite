import Link from "@/components/IntentLink";
import { cn } from "@/lib/utils";
import { btn } from "./glass";

export function BroadcastPagination({ path, page, hasMore }: { path: string; page: number; hasMore: boolean }) {
  if (page === 1 && !hasMore) return null;
  return (
    <nav aria-label="Pagination" className="mt-5 flex items-center justify-end gap-2">
      {page > 1 && <Link href={`${path}?page=${page - 1}`} className={cn(btn.light, btn.sm)}>Previous</Link>}
      <span className="px-2 text-[13px] text-[var(--g-muted-ink)]">Page {page}</span>
      {hasMore && <Link href={`${path}?page=${page + 1}`} className={cn(btn.light, btn.sm)}>Next</Link>}
    </nav>
  );
}
