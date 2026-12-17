import {
  BookOpen,
  LayoutDashboard,
  ContactRound,
  Users,
  Target,
  CreditCard,
  Network,
  DollarSign,
  Settings,
  Ticket,
  Boxes,
  Wallet,
  MessageSquare,
  Megaphone,
  FileText,
  Files,
  HeartPulse,
  HelpCircle,
  BarChart3,
  Coins,
  RotateCcw,
  Sparkles,
  Shield,
  TrendingUp,
  ScrollText,
  Activity,
  Scale,
  ShieldCheck,
  Landmark,
  ShieldAlert,
  Bell,
  Trophy,
  type LucideIcon,
  FileBadge,
  ReceiptText,
  Cable,
} from "lucide-react";
import type { AdminRole } from "@/lib/admin-context";

const sections = [
  {
    title: "Workspace",
    items: [
      { icon: LayoutDashboard, label: "Overview", href: "/admin" },
      { icon: ContactRound, label: "Customer 360", href: "/admin/customers" },
      { icon: Users, label: "Users", href: "/admin/users" },
      { icon: MessageSquare, label: "Support Tickets", href: "/admin/tickets" },
      { icon: Bell, label: "Notifications", href: "/admin/notifications" },
    ],
  },
  {
    title: "Finance",
    items: [
      { icon: CreditCard, label: "Purchases", href: "/admin/purchases" },
      { icon: ReceiptText, label: "Orders", href: "/admin/orders" },
      { icon: Landmark, label: "Payments", href: "/admin/payments" },
      { icon: DollarSign, label: "Payouts", href: "/admin/payouts" },
      { icon: Coins, label: "Stipends & Rewards", href: "/admin/rewards" },
      { icon: Network, label: "Affiliates", href: "/admin/affiliates" },
      { icon: Cable, label: "Payment Gateways", href: "/admin/payment-gateways" },
    ],
  },
  {
    title: "Compliance",
    items: [
      { icon: ShieldCheck, label: "KYC", href: "/admin/kyc" },
      { icon: ShieldAlert, label: "Fraud Detection", href: "/admin/fraud" },
      { icon: Trophy, label: "Contest Referrals", href: "/admin/contest" },
    ],
  },
  {
    title: "Trading",
    items: [
      { icon: Activity, label: "Risk Dashboard", href: "/admin/trading/dashboard" },
      { icon: Wallet, label: "Trading Accounts", href: "/admin/trading/accounts" },
      { icon: RotateCcw, label: "Resets & Activations", href: "/admin/resets" },
      { icon: Scale, label: "Rule Engine", href: "/admin/trading/rules" },
      { icon: Boxes, label: "Platforms & API", href: "/admin/trading/platforms" },
    ],
  },
  {
    title: "Growth",
    items: [
      { icon: Target, label: "Challenges", href: "/admin/challenges" },
      { icon: Ticket, label: "Coupons", href: "/admin/coupons" },
      { icon: FileBadge, label: "Certificates", href: "/admin/certificates" },
      { icon: Megaphone, label: "Broadcasts", href: "/admin/broadcasts" },
      { icon: TrendingUp, label: "Reports", href: "/admin/reports" },
    ],
  },
  {
    title: "Content",
    items: [
      { icon: FileText, label: "CMS", href: "/admin/cms" },
      { icon: BarChart3, label: "Stats", href: "/admin/stats" },
      { icon: HelpCircle, label: "FAQs", href: "/admin/faqs" },
      { icon: Sparkles, label: "Assistant Log", href: "/admin/assistant" },
      { icon: Files, label: "Page Directory", href: "/admin/page-directory" },
      { icon: BookOpen, label: "Master Guide", href: "/admin/master-guide" },
    ],
  },
  {
    title: "System",
    items: [
      { icon: HeartPulse, label: "Infrastructure Health", href: "/admin/infrastructure-health" },
      { icon: Shield, label: "Roles & Permissions", href: "/admin/roles" },
      { icon: Users, label: "Staff Access", href: "/admin/staff-access" },
      { icon: Activity, label: "API Logs", href: "/admin/api-logs" },
      { icon: ScrollText, label: "Audit Logs", href: "/admin/audit" },
      { icon: Settings, label: "Settings", href: "/admin/settings" },
    ],
  },
];

const roleRoutes: Record<Exclude<AdminRole, "super_admin">, string[]> = {
  finance: ["", "users", "customers", "purchases", "payouts", "certificates", "rewards", "affiliates", "reports"],
  support: ["", "users", "customers", "tickets", "trading/accounts"],
  marketing: ["", "broadcasts", "tickets", "assistant", "faqs", "cms", "stats", "coupons", "challenges"],
};

export function getAdminNavigation(role: AdminRole) {
  if (role === "super_admin") return sections;
  const allowed = new Set(["master-guide", ...(roleRoutes[role] ?? [])].map(slug => "/admin" + (slug ? "/" + slug : "")));
  return sections.map(section => ({ ...section, items: section.items.filter(item => allowed.has(item.href)) })).filter(section => section.items.length);
}
export function isAdminSectionActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}
