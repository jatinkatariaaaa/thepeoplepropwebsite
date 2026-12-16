import "@/app/workspace.css";
import "@/app/trader-glass.css";
import type { Viewport } from "next";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { ClientSidebar } from "@/components/dashboard/ClientSidebar";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { DASH_THEME_SCRIPT } from "@/components/dashboard/theme";
import { AssistantWidget } from "@/components/assistant/assistant-widget";
import { cn } from "@/lib/utils";
import { getVerifiedUserId } from "@/lib/api-auth";
import { getSidebarFlags } from "@/lib/sidebar-flags";
import { settlePendingReward } from "@/lib/referrals";
import { supabaseAdmin } from "@/lib/supabase";
import styles from "./dashboard.module.css";

export const viewport: Viewport = {
  themeColor: "#f3f5f4",
};

async function DashboardSidebar({ userId }: { userId: string | undefined }) {
  if (!userId) return <ClientSidebar />;
  // The admin panel's own rule (getAdminRole), so every admin, whatever their role, gets the button.
  const { hasPartnerDesk, isAdmin } = await getSidebarFlags(userId);
  return <ClientSidebar hasPartnerDesk={hasPartnerDesk} isAdmin={isAdmin} />;
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Verify the identity locally for the profile check and sidebar.
  const userId = await getVerifiedUserId();
  if (userId) {
    const { data: profile, error } = await supabaseAdmin.from("profiles")
      .select("signup_details_pending")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw new Error("Could not check your profile. Please try again.");
    if (profile?.signup_details_pending) redirect("/complete-profile");
    // A contest reward taken at checkout whose trading account couldn't be created then gets it now;
    // the account list picks it up live. Runs after the page is sent, so the dashboard never waits on the platform.
    after(() => settlePendingReward(userId));
  }
  return (
    // .v2-scope switches on the glass system (src/app/glass.css); styles.light turns it to the light side.
    // <html data-dash="dark"> (set by the theme toggle) turns the same markup dark: see dashboard.module.css.
    <div className={cn("workspace v2-scope trader-glass relative isolate min-h-screen overflow-x-clip antialiased", styles.light)}>
      <script dangerouslySetInnerHTML={{ __html: DASH_THEME_SCRIPT }} />

      <Suspense fallback={<ClientSidebar />}>
        <DashboardSidebar userId={userId ?? undefined} />
      </Suspense>
      <div className="flex min-h-screen flex-col lg:pl-[240px]">
        <DashboardHeader />
        <main className="flex-1 px-4 pt-7 pb-24 sm:px-6 lg:px-8 lg:pt-8">
          {children}
        </main>
      </div>
      <AssistantWidget supportHref="/dashboard/support" />
    </div>
  );
}
