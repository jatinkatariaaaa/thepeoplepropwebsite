export { BROADCAST_AUDIENCES as audienceLabels } from "@/lib/broadcasts";

const istOffset = (5 * 60 + 30) * 60_000;
const campaignDateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function campaignTimeInput(iso: string | null) {
  return iso ? new Date(Date.parse(iso) + istOffset).toISOString().slice(0, 16) : "";
}

export function campaignTimeIso(input: string, previous?: string | null) {
  if (!input) return "";
  if (previous && campaignTimeInput(previous) === input) return previous;
  return new Date(`${input}+05:30`).toISOString();
}

export function formatCampaignTime(iso: string) {
  return `${campaignDateFormat.format(new Date(iso))} IST`;
}

export function isCampaignScheduled(startsAt: string | null) {
  return Boolean(startsAt && Date.parse(startsAt) > Date.now());
}
