import { PROGRAM_ORDER, programDetails } from "@/data/catalogue";
import { blogCards } from "@/lib/data/blogs";
import paths from "./page-paths.json";

export type DirectoryEntry = {
  name: string;
  area: "Website" | "Account access" | "Dashboard" | "Admin";
  path: string;
  source: string;
  href?: string;
  actionLabel?: string;
  note?: string;
};

const names: Record<string, string> = {
  "/": "Homepage",
  "/v2": "Homepage V2 preview",
  "/about": "About us",
  "/aml-policy": "AML policy",
  "/cookie": "Cookie policy",
  "/faqs": "FAQs",
  "/help": "Help centre",
  "/privacy": "Privacy policy",
  "/terms": "Terms and conditions",
  "/contest": "Referral contest",
  "/dashboard/contest": "Referral contest",
  "/dashboard/new-challenge": "New account checkout",
  "/dashboard": "Trader dashboard",
  "/dashboard/insights": "Trader insights",
  "/dashboard/calendar": "Economic calendar",
  "/admin": "Admin overview",
  "/admin/customers": "Customer 360",
  "/admin/api-logs": "API logs",
  "/admin/assistant": "Assistant log",
  "/admin/audit": "Admin Activity History",
  "/admin/analytics": "Live Business Analytics",
  "/admin/traders": "Live Traders Monitor",
  "/admin/maintenance": "Maintenance Mode",
  "/admin/emergency": "Emergency Controls",
  "/admin/cms": "CMS",
  "/admin/contest": "Contest referrals",
  "/admin/faqs": "FAQs",
  "/admin/fraud": "Fraud detection",
  "/admin/kyc": "KYC",
  "/admin/resets": "Resets and activations",
  "/admin/rewards": "Stipends and rewards",
  "/admin/roles": "Roles and permissions",
  "/admin/tickets": "Support tickets",
  "/admin/trading/dashboard": "Risk dashboard",
  "/admin/trading/accounts": "Trading accounts",
  "/admin/trading/platforms": "Platforms and API",
  "/admin/trading/rules": "Rule engine",
};

const records: Record<string, [string, string, string]> = {
  "/performance/[token]": ["Shared performance profile", "/dashboard/insights", "Manage sharing"],
  "/verify/[id]": ["Certificate verification", "/admin/certificates", "Find certificate"],
  "/admin/trading/accounts/[id]": ["Trading account details", "/admin/trading/accounts", "Choose account"],
  "/admin/customers/[id]": ["Customer 360 profile", "/admin/customers", "Choose customer"],
  "/admin/tickets/[id]": ["Support ticket conversation", "/admin/tickets", "Choose ticket"],
  "/admin/broadcasts/[id]": ["Broadcast editor", "/admin/broadcasts", "Choose broadcast"],
  "/admin/cms/[pageKey]": ["CMS page editor", "/admin/cms", "Choose content"],
  "/dashboard/account/[id]": ["Trader account details", "/dashboard", "Choose account"],
  "/dashboard/announcements/[id]": ["Announcement details", "/dashboard/announcements", "Choose announcement"],
};

const guestNote = "Open in a private window to view while signed in.";
const notes: Record<string, string> = {
  "/login": guestNote,
  "/complete-profile": "Shown during onboarding when profile details are missing.",
  "/auth/reset-password": "Requires a password recovery session.",
  "/partner-desk": "Requires partner access.",
};

function entriesFor(file: string): DirectoryEntry[] {
  const parts = file.split("/").slice(0, -1).filter(part => !part.startsWith("("));
  const path = "/" + parts.join("/");
  const source = "src/app/" + file;
  let area: DirectoryEntry["area"] = "Website";
  if (file.startsWith("(admin)/")) area = "Admin";
  if (file.startsWith("(dashboard)/")) area = "Dashboard";
  if (file.startsWith("(auth)/") || parts[0] === "auth") area = "Account access";

  if (path === "/blog/[slug]") {
    return blogCards.map(post => ({ area, source, name: post.title, path: "/blog/" + post.slug }));
  }
  if (path === "/challenges/[program]") {
    return PROGRAM_ORDER.map(key => ({ area, source, name: programDetails[key].name + " account", path: "/challenges/" + key }));
  }

  const record = records[path];
  const title = parts.at(-1)?.replaceAll("-", " ").replace(/\b\w/g, letter => letter.toUpperCase());
  const entries: DirectoryEntry[] = [{
    area, source, path, name: record?.[0] ?? names[path] ?? title ?? "Homepage",
    href: record?.[1], actionLabel: record?.[2], note: notes[path],
  }];
  if (path === "/login") entries.push({ area, source, path: "/login?mode=signup", name: "Sign up", note: guestNote });
  if (path === "/admin/broadcasts/[id]") entries.push({ area, source, path: "/admin/broadcasts/new", name: "Create broadcast" });
  if (path === "/dashboard/new-challenge") entries.push({ area, source, path: path + "?reward=contest", name: "Contest reward checkout", note: "Requires an eligible referral reward." });
  return entries;
}

export function getDirectoryEntries(): DirectoryEntry[] {
  return paths.flatMap(entriesFor).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

