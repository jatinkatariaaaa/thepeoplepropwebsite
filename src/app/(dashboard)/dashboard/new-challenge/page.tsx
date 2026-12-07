import { Suspense } from "react";
import Link from "@/components/IntentLink";
import { NewChallengeForm } from "@/components/dashboard/NewChallengeForm";
import { PageTitle, btn } from "@/components/dashboard/glass";
import { getCampaignCheckout } from "@/lib/broadcast-checkout";
import { getVerifiedUserId } from "@/lib/api-auth";
import { getRewardOffer, REWARD_REFUSAL } from "@/lib/referrals";
import { isProgramKey } from "@/data/catalogue";

export default async function NewChallengePage({ searchParams }: { searchParams: Promise<{ campaign?: string | string[]; reward?: string | string[] }> }) {
  const { campaign: campaignId, reward } = await searchParams;
  if (reward === "contest") return <ContestRewardCheckout />;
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

/** Opened by the Claim button on the Contest page: the free account, nothing to pay today. */
async function ContestRewardCheckout() {
  const userId = await getVerifiedUserId();
  const offer = userId ? await getRewardOffer(userId) : null;
  const program = offer?.ok && isProgramKey(offer.program) ? offer.program : null;

  return (
    <div className="mx-auto max-w-7xl">
      <PageTitle lead="Free" fade="account" lede="Your referral contest reward. Choose a size and confirm: there's nothing to pay today." />
      {offer && program ? (
        <Suspense fallback={null}>
          <NewChallengeForm key="contest-reward" reward={{ program, size: offer.size, target: offer.target }} />
        </Suspense>
      ) : (
        <div role="alert" className="mb-5 flex flex-col items-start gap-3 rounded-2xl bg-amber-50 px-4 py-4 text-sm text-amber-900 ring-1 ring-amber-900/10 sm:flex-row sm:items-center sm:justify-between">
          <p>{offer ? REWARD_REFUSAL[offer.ok ? "unavailable" : offer.reason] : "We couldn't load your reward. Please try again."}</p>
          <Link href="/dashboard/contest" className={btn.ink}>
            Back to the Contest page
          </Link>
        </div>
      )}
    </div>
  );
}
