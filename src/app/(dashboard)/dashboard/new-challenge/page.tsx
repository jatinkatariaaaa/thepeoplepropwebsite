import { Suspense } from "react";
import { NewChallengeForm } from "@/components/dashboard/NewChallengeForm";
import { PageTitle } from "@/components/dashboard/glass";
import { getCampaignCheckout } from "@/lib/broadcast-checkout";

export default async function NewChallengePage({ searchParams }: { searchParams: Promise<{ campaign?: string | string[] }> }) {
  const { campaign: campaignId } = await searchParams;
  const campaign = typeof campaignId === "string" ? await getCampaignCheckout(campaignId) : null;

  return (
    <div className="mx-auto max-w-7xl">
      <PageTitle lead="New" fade="account" lede="Choose a route, a size and any add-ons. The price is confirmed on our server before you pay." />
      {campaign?.error && (
        <p role="alert" className="mb-5 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-900/10">
          {campaign.error}
        </p>
      )}
      <Suspense fallback={null}>
        <NewChallengeForm key={campaignId?.toString() ?? ""} campaign={campaign} />
      </Suspense>
    </div>
  );
}
