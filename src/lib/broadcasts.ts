export const ANNOUNCEMENTS_PATH = "/dashboard/announcements";
export const BROADCASTS_PATH = "/admin/broadcasts";
export const ANNOUNCEMENT_READ_EVENT = "announcement-read";
export const BROADCAST_ADMIN_HEADER = "x-tpp-broadcast-action";
export const BROADCAST_IMAGE_TYPES = "image/jpeg,image/png,image/webp";
export const BROADCAST_IMAGE_LIMIT = 3 * 1024 * 1024;

export const BROADCAST_LIMITS = { title: 100, body: 3000, label: 32, url: 2048, alt: 160 };

export type BroadcastStatus = "draft" | "published" | "archived";

export type BroadcastSummary = {
  id: string;
  title: string;
  summary: string;
  pinned: boolean;
  published_at: string;
};

export type AnnouncementBell = {
  unread: number;
  items: (BroadcastSummary & { is_read: boolean })[];
};

export type BroadcastContent = {
  title: string;
  body: string;
  image_alt: string | null;
  cta_label: string | null;
  cta_url: string | null;
  pinned: boolean;
  expires_at: string | null;
};

export type BroadcastDraft = BroadcastContent & {
  id: string;
  revision: number;
  status: BroadcastStatus;
  image_path: string | null;
  published_at: string | null;
};

export const announcementDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));

export function validBroadcastLink(value: string) {
  if (!value || /[\\\s]/.test(value)) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function broadcastPage(value?: string) {
  const page = Number(value ?? 1);
  return Number.isSafeInteger(page) && page >= 1 && page <= 10000 ? page : 1;
}
