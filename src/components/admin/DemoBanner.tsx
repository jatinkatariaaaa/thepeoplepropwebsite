import { Eye } from "lucide-react";

/** Shown across the admin panel to a read-only demo login (admin_demo_access). */
export function DemoBanner({ until }: { until: string }) {
  const ends = new Date(until).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata", timeZoneName: "short",
  });
  return (
    <div role="status" className="sticky top-0 z-40 flex items-center justify-center gap-2 border-b border-amber-300/70 bg-amber-50 px-4 py-2 text-center text-[13px] font-medium text-amber-900">
      <Eye className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        Read-only demo. You can open every page; nothing you change is saved, and keys and passwords are hidden. Access ends {ends}.
      </span>
    </div>
  );
}
