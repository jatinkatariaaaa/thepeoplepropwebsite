"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Coins, Gift, ShieldCheck, Trophy, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { ALL_SIZES, addOns, isResetIncluded, programs, type AccountSize, type AddOnKey, type ProgramKey } from "@/data/programs";
import { PERKS, isProgramKey, programDetails } from "@/data/catalogue";
import { useHydratedPrograms } from "@/hooks/useHydratedPrograms";
import { buildQuote, type CouponInfo } from "@/lib/pricing";
import { couponAccountMismatch, couponAppliesToAccount } from "@/lib/coupon-eligibility";
import type { CampaignCheckout } from "@/lib/broadcast-checkout";
import { Panel, SectionTitle, btn, field, fieldLabel } from "./glass";

type PlatformOption = { id: string; name: string; extra_fee_pct?: number | null };

/** Checkout opened by the Claim button on the Contest page: the reward program at any size, nothing to pay today. */
export type RewardCheckout = { program: ProgramKey; size: number; target: number };

const usd = (n: number) => (n === 0 ? "Free" : `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
const sizeLabel = (n: number) => (n >= 1000 ? `$${n / 1000}K` : `$${n}`);

/**
 * What the contest reward can include with nothing to pay today. On pay-after-pass programs (Access)
 * extras join the fee due after passing, except the paid $5K reset, which is charged at checkout; on
 * other programs only the extras that come included.
 */
const rewardAllows = (key: AddOnKey, payAfterPass: boolean, size: number) => (key === "free-retry" ? isResetIncluded(size) : payAfterPass);

function RadioCircle({ selected }: { selected: boolean }) {
  return (
    <span aria-hidden className={cn("flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full ring-1 transition-all", selected ? "bg-[var(--g-ink)] ring-[var(--g-ink)]" : "bg-white ring-black/20")}>
      <span className={cn("h-2 w-2 rounded-full bg-[var(--g-lime)] transition-transform", selected ? "scale-100" : "scale-0")} />
    </span>
  );
}

const card = (selected: boolean) =>
  cn(
    "cursor-pointer rounded-[18px] text-left ring-1 transition-all",
    selected ? "bg-[var(--g-lime)]/[0.14] ring-2 ring-[var(--g-ink)] shadow-[0_14px_30px_-18px_rgba(16,40,34,0.45)]" : "bg-white/55 ring-black/[0.07] hover:bg-white/85 hover:ring-black/15",
  );

const skeleton = "w-full animate-pulse rounded-[18px] bg-white/55 ring-1 ring-black/[0.05]";

export function NewChallengeForm({ campaign = null, reward = null }: { campaign?: CampaignCheckout | null; reward?: RewardCheckout | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const { programs: livePrograms, isLoading } = useHydratedPrograms();

  const initialProgram = reward?.program ?? campaign?.programKey ?? params.get("program");
  const initialSize = reward?.size ?? campaign?.accountSize ?? Number(params.get("size"));
  const [programKey, setProgramKey] = useState<ProgramKey>(initialProgram && isProgramKey(initialProgram) ? initialProgram : programs[0].key);
  const [size, setSize] = useState<AccountSize>((ALL_SIZES as number[]).includes(initialSize) ? (initialSize as AccountSize) : 25_000);
  const [selected, setSelected] = useState<AddOnKey[]>([]);
  const [platforms, setPlatforms] = useState<PlatformOption[]>([]);
  const [platform, setPlatform] = useState("");
  const [agreed, setAgreed] = useState(false);

  // a personal code arrives in the link from the dashboard (?code=), and is checked once the form is up
  const linkCode = !reward && !campaign ? (params.get("code") ?? "").trim().toUpperCase() : "";
  const [promoInput, setPromoInput] = useState(campaign?.coupon?.code ?? linkCode);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponInfo | null>(campaign?.coupon ?? null);
  const [promoError, setPromoError] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);

  const [info, setInfo] = useState({ firstName: "", lastName: "", country: "", address: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) router.push("/login?redirect=/dashboard/new-challenge");
    });
    supabase.rpc("list_public_platforms").then(({ data }) => {
      const list = (data ?? []) as PlatformOption[];
      setPlatforms(list);
      if (list[0]) setPlatform(list[0].name);
    });
  }, [router]);

  const program = useMemo(() => livePrograms.find((p) => p.key === programKey) ?? livePrograms[0], [programKey, livePrograms]);
  const detail = programDetails[program.key];
  const isAccess = program.key === "access";

  const sizes = useMemo(
    () =>
      (Object.keys(program.fees) as unknown as string[])
        .map((s) => Number(s) as AccountSize)
        .filter((s) => program.fees[s] != null)
        .sort((a, b) => a - b),
    [program],
  );
  const effectiveSize = sizes.includes(size) ? size : (sizes.filter((s) => s <= size).pop() ?? sizes[0]);
  const base = program.fees[effectiveSize] ?? 0;
  const platformExtraPct = Number(platforms.find((p) => p.name === platform)?.extra_fee_pct ?? 0);
  const coupon = appliedCoupon && couponAppliesToAccount(appliedCoupon.eligibility, program.key, effectiveSize)
    ? appliedCoupon
    : null;
  const couponBlocked = appliedCoupon !== null && coupon === null;

  // the reward order carries only what it can include with nothing to pay today
  const orderAddOns = useMemo(
    () => (reward ? selected.filter((key) => rewardAllows(key, isAccess, effectiveSize)) : selected),
    [reward, selected, isAccess, effectiveSize],
  );
  const quote = useMemo(
    () =>
      buildQuote({
        programKey: program.key,
        size: effectiveSize,
        base,
        addOnKeys: orderAddOns,
        platformExtraPct,
        coupon,
        payAfterPass: isAccess,
        upfrontFee: PERKS.accessUpfront,
        startFeeWaived: Boolean(reward),
      }),
    [program.key, effectiveSize, base, orderAddOns, platformExtraPct, coupon, isAccess, reward],
  );

  const availableAddOns = addOns.filter(
    (a) =>
      a.appliesTo.includes(program.key) &&
      (!reward || rewardAllows(a.key, isAccess, effectiveSize)) &&
      // buy one, get one: the free second account takes the place of the reset
      !(quote.bonusAccount && a.key === "free-retry"),
  );
  const toggle = (key: AddOnKey) => setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const applyPromo = async (entered = promoInput) => {
    setPromoError("");
    const code = entered.trim().toUpperCase();
    if (!code) return setAppliedCoupon(null);
    setPromoBusy(true);
    try {
      // signed in: a personal code works only on its owner's account
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ programKey: program.key, accountSize: effectiveSize, addOns: selected, platform, promoCode: code }),
      });
      const data = await res.json();
      if (!res.ok || !data.coupon) {
        setAppliedCoupon(null);
        setPromoError(data.error || "That promo code is not valid.");
      } else {
        setAppliedCoupon(data.coupon);
      }
    } catch {
      setPromoError("Could not check that code. Try again.");
    }
    setPromoBusy(false);
  };

  // check the code from the link once, against the program and size the link chose
  const [linkCodeChecked, setLinkCodeChecked] = useState(!linkCode);
  useEffect(() => {
    if (linkCodeChecked || isLoading) return;
    const timer = window.setTimeout(() => {
      setLinkCodeChecked(true);
      void applyPromo(linkCode);
    }, 0);
    return () => window.clearTimeout(timer);
    // applyPromo reads the current form; this runs once, when the programs have loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkCodeChecked, isLoading]);

  const checkout = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({
          // the reward order: the server takes the program from the contest terms and checks the claim
          ...(reward
            ? { reward: "contest", accountSize: effectiveSize, addOns: orderAddOns, platform }
            : {
                programKey: program.key,
                accountSize: effectiveSize,
                addOns: selected,
                platform,
                promoCode: coupon?.code ?? null,
                ...(campaign?.id ? { campaignId: campaign.id } : {}),
              }),
          fullName: `${info.firstName} ${info.lastName}`.trim(),
          country: info.country,
          address: info.address,
        }),
      });
      const data = await res.json();
      if (!res.ok) setMessage({ tone: "error", text: data.error || "Checkout failed. Please try again." });
      else if (data.invoice_url) {
        setMessage({
          tone: "ok",
          text: reward
            ? `${data.message || "Your free account is ready."} Taking you to the Contest page…`
            : data.account
              ? "Your account is ready. Taking you to the dashboard…"
              : "Redirecting to the payment page…",
        });
        window.location.href = data.invoice_url;
        return;
      } else setMessage({ tone: "error", text: "The payment page could not be opened. Please contact support." });
    } catch {
      setMessage({ tone: "error", text: "Something went wrong. Please try again." });
    }
    setBusy(false);
  };

  const paidToday = Boolean(reward) && quote.dueToday > 0;
  const canPay = agreed && info.firstName.trim() && info.lastName.trim() && !busy && !promoBusy && !couponBlocked && !paidToday;
  const perksLine = [
    { icon: Coins, text: `${PERKS.stipend.ratePct}% monthly stipend: ${usd(Math.round((effectiveSize * PERKS.stipend.ratePct) / 100))} a month` },
    { icon: Zap, text: `First ${PERKS.onDemandPayouts} payouts on demand` },
  ];
  const feeNote = reward && isAccess ? `Nothing to pay today. The account fee is due within ${PERKS.accessActivationHours} hours of passing Phase 2.` : detail.feeNote;

  return (
    <div className="grid grid-cols-1 gap-6 pb-16 sm:pb-20 lg:gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(360px,420px)]">
      <div className="min-w-0 space-y-9 sm:space-y-10">
        <section>
          {reward ? (
            <>
              <SectionTitle as="h3" title="Your contest reward" sub={`${reward.target} sign-ups that count unlocked this account. Choose any size below.`} />
              <div className={cn(card(true), "flex cursor-default items-start gap-3 p-4")}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--g-ink)] text-[var(--g-lime)]">
                  <Trophy className="h-4 w-4" strokeWidth={2} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] leading-tight font-semibold text-[var(--g-ink)]">Free {program.shortLabel} account</span>
                  <span className="mt-1 block text-[12.5px] leading-snug text-[var(--g-muted-ink)]">
                    {isAccess
                      ? `No $${PERKS.accessUpfront} start fee. You pay the account fee only if you pass, within ${PERKS.accessActivationHours} hours of passing Phase 2.`
                      : "Nothing to pay. One reward per person."}
                  </span>
                </span>
              </div>
            </>
          ) : (
            <>
              <SectionTitle as="h3" title="Account type" sub="Five routes to a funded account. The rules of each are one tap away." />
              {isLoading ? (
                <div className={cn(skeleton, "h-20")} />
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {livePrograms.map((p) => {
                    const on = program.key === p.key;
                    return (
                      <button key={p.key} type="button" onClick={() => setProgramKey(p.key)} className={cn(card(on), "flex min-h-[72px] items-start gap-3 p-4")}>
                        <span className="mt-0.5">
                          <RadioCircle selected={on} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14px] leading-tight font-semibold text-[var(--g-ink)]">{p.shortLabel}</span>
                          <span className="mt-1 line-clamp-2 block text-[12px] leading-snug text-[var(--g-muted-ink)]">{p.tagline}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[18px] bg-white/55 px-4 py-3 text-[12.5px] text-[var(--g-muted-ink)] ring-1 ring-black/[0.06]">
            <span>
              Target <b className="text-[var(--g-ink)]">{detail.phases.length ? detail.phases.map((p) => `${p.targetPct}%`).join(" + ") : "none"}</b>
            </span>
            <span>
              Daily loss <b className="text-[var(--g-ink)]">{detail.funded.dailyLossPct}%</b>
            </span>
            <span>
              Max loss <b className="text-[var(--g-ink)]">{detail.funded.maxLossPct}%</b>
            </span>
            <span>
              Min days <b className="text-[var(--g-ink)]">{detail.phases[0]?.minTradingDays ?? 0}</b>
            </span>
            <Link href={`/challenges/${program.key}`} target="_blank" className="ml-auto font-semibold text-[var(--g-emerald)] underline-offset-4 hover:underline">
              Full {detail.name} rules
            </Link>
          </div>
        </section>

        <section>
          <SectionTitle
            as="h3"
            title="Account size"
            sub={
              reward
                ? isAccess
                  ? "Nothing to pay today. The fee shown is due only after you pass."
                  : "Free with your contest reward."
                : isAccess
                  ? `Pay $${PERKS.accessUpfront} today. The fee shown is due only after you pass.`
                  : "One-time fee. No monthly charges."
            }
          />
          {isLoading ? (
            <div className={cn(skeleton, "h-24")} />
          ) : (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3">
              {sizes.map((s) => {
                const on = effectiveSize === s;
                return (
                  <button key={s} type="button" onClick={() => setSize(s)} className={cn(card(on), "flex items-center gap-3 px-4 py-3.5")}>
                    <RadioCircle selected={on} />
                    <span className="min-w-0">
                      <span className="g-num block text-[16px] leading-tight font-semibold text-[var(--g-ink)]">{sizeLabel(s)}</span>
                      <span className="g-num mt-0.5 block text-[12px] text-[var(--g-muted-ink)]">{reward && !isAccess ? "Free" : usd(program.fees[s] ?? 0)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {availableAddOns.length > 0 && (
          <section>
            <SectionTitle
              as="h3"
              title="Add-ons"
              sub={reward ? (isAccess ? "Paid extras are added to the fee due after you pass." : "Included with this account.") : "See what's included and choose any paid extras."}
            />
            <div className="grid gap-3">
              {availableAddOns.map((a) => {
                const granted = quote.addOns.some((line) => line.key === a.key && line.free);
                const on = selected.includes(a.key) || granted;
                const cost = granted ? 0 : Math.round(base * a.feePct) / 100;
                return (
                  <button key={a.key} type="button" disabled={granted} onClick={() => toggle(a.key)} aria-pressed={on} className={cn(card(on), "flex items-center justify-between gap-4 px-4 py-3.5 disabled:cursor-default")}>
                    <span className="flex min-w-0 items-start gap-3">
                      <span className={cn("mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md ring-1", on ? "bg-[var(--g-ink)] ring-[var(--g-ink)]" : "bg-white ring-black/20")}>
                        {on ? <Check className="h-3 w-3 text-[var(--g-lime)]" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[14px] font-semibold text-[var(--g-ink)]">{a.label}</span>
                        <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--g-muted-ink)]">{a.description}</span>
                      </span>
                    </span>
                    <span className="g-num shrink-0 text-[13px] font-semibold text-[var(--g-emerald)]">{granted ? "Included" : `+${usd(cost)}`}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {platforms.length > 1 && (
          <section>
            <SectionTitle as="h3" title="Trading platform" />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {platforms.map((p) => {
                const on = platform === p.name;
                const extra = Math.round(base * Number(p.extra_fee_pct ?? 0)) / 100;
                return (
                  <button key={p.id} type="button" onClick={() => setPlatform(p.name)} className={cn(card(on), "flex min-h-[52px] items-center justify-between gap-3 px-4 py-3.5")}>
                    <span className="flex min-w-0 items-center gap-3">
                      <RadioCircle selected={on} />
                      <span className="truncate text-[13px] font-semibold text-[var(--g-ink)]">{p.name}</span>
                    </span>
                    <span className="g-num shrink-0 text-[12px] font-semibold text-[var(--g-emerald)]">{extra === 0 ? "Included" : `+${usd(extra)}`}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section>
          <SectionTitle as="h3" title="Your details" sub="Use the name on your government ID. Payouts are only sent to the account holder." />
          <Panel className="p-4 sm:p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(
                [
                  ["firstName", "First name", "given-name"],
                  ["lastName", "Last name", "family-name"],
                  ["country", "Country", "country-name"],
                  ["address", "Billing address", "street-address"],
                ] as const
              ).map(([key, label, auto]) => (
                <div key={key} className={key === "address" ? "sm:col-span-2" : undefined}>
                  <label className={fieldLabel} htmlFor={`nc-${key}`}>
                    {label}
                  </label>
                  <input id={`nc-${key}`} type="text" autoComplete={auto} value={info[key]} onChange={(e) => setInfo({ ...info, [key]: e.target.value })} className={field()} />
                </div>
              ))}
            </div>
          </Panel>
        </section>

        <section>
          <SectionTitle as="h3" title="Payment" />
          <div className={cn(card(true), "flex cursor-default items-center gap-3 px-4 py-4")}>
            <RadioCircle selected />
            {reward ? (
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-[var(--g-ink)]">Nothing to pay today</span>
                <span className="mt-0.5 block text-[12.5px] text-[var(--g-muted-ink)]">
                  {isAccess
                    ? `Your account is issued as soon as you confirm. If you pass, you have ${PERKS.accessActivationHours} hours to pay the account fee from your dashboard and receive the funded account.`
                    : "Your account is issued as soon as you confirm."}
                </span>
              </span>
            ) : (
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-[var(--g-ink)]">Crypto</span>
                <span className="mt-0.5 block text-[12.5px] text-[var(--g-muted-ink)]">USDT, BTC, ETH and 100+ coins through NOWPayments. Your account is issued when the network confirms the payment.</span>
              </span>
            )}
          </div>
        </section>
      </div>

      <div className="w-full min-w-0">
        <div className="space-y-6 xl:sticky xl:top-24">
          {!reward && (
            <section>
              <SectionTitle as="h3" title="Promo code" />
              <div className="flex flex-col gap-2.5 min-[420px]:flex-row">
                <input type="text" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} disabled={promoBusy} placeholder="Enter code" aria-label="Promo code" className={cn(field(), "min-w-0 flex-1 text-[13px] font-medium tracking-wide uppercase")} />
                <button type="button" onClick={() => void applyPromo()} disabled={promoBusy} className={btn.ink}>
                  {promoBusy ? "Checking…" : "Apply"}
                </button>
              </div>
              {(promoError || couponBlocked) && (
                <p role="alert" className="mt-2 px-1 text-[12px] font-medium text-red-600">{promoError || couponAccountMismatch}</p>
              )}
              {appliedCoupon && (
                <div className="mt-2 flex items-center gap-2 px-1 text-[12px] font-semibold">
                  {coupon && (
                    <span role="status" className="text-[var(--g-emerald)]">
                      {coupon.bonusAccount ? `${coupon.code} applied: a second account free.` : `${coupon.code} applied.`}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => { setAppliedCoupon(null); setPromoInput(""); setPromoError(""); }}
                    disabled={promoBusy}
                    className="text-[var(--g-ink)] underline underline-offset-2"
                  >
                    Remove promo code
                  </button>
                </div>
              )}
            </section>
          )}

          <Panel className="overflow-hidden">
            <div className="border-b border-black/[0.06] p-5 sm:p-6">
              <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--g-ink)]">Order summary</h3>
              {reward ? <p className="mt-1 text-[12.5px] font-semibold text-[var(--g-emerald)]">Referral contest reward</p> : null}
            </div>
            <div className="border-b border-black/[0.06] p-5 sm:p-6">
              <dl className="space-y-3 text-[13px]">
                <div className="flex justify-between gap-4 font-medium text-[var(--g-ink)]">
                  <dt>
                    {sizeLabel(effectiveSize)} {program.shortLabel}
                  </dt>
                  <dd className="g-num font-semibold">{usd(quote.base)}</dd>
                </div>
                {quote.addOns.map((l) => (
                  <div key={l.key} className="flex justify-between gap-4 text-[var(--g-muted-ink)]">
                    <dt>{l.label}</dt>
                    <dd className={cn("g-num", l.free && "font-semibold text-[var(--g-emerald)]")}>{l.free ? "Included" : `+${usd(l.amount)}`}</dd>
                  </div>
                ))}
                {quote.platformFee > 0 ? (
                  <div className="flex justify-between gap-4 text-[var(--g-muted-ink)]">
                    <dt>{platform}</dt>
                    <dd className="g-num">+{usd(quote.platformFee)}</dd>
                  </div>
                ) : null}
                {quote.discount > 0 ? (
                  <div className="flex justify-between gap-4 font-semibold text-[var(--g-emerald)]">
                    <dt>Promo {quote.couponCode}</dt>
                    <dd className="g-num">-{usd(quote.discount)}</dd>
                  </div>
                ) : null}
                {quote.bonusAccount ? (
                  <div className="flex justify-between gap-4 font-semibold text-[var(--g-emerald)]">
                    <dt>
                      Second {sizeLabel(effectiveSize)} {program.shortLabel} ({quote.couponCode})
                    </dt>
                    <dd className="g-num">Free</dd>
                  </div>
                ) : null}
                {quote.waived > 0 ? (
                  <div className="flex justify-between gap-4 font-semibold text-[var(--g-emerald)]">
                    <dt>{isAccess ? `$${PERKS.accessUpfront} start fee` : "Contest reward"}</dt>
                    <dd className="g-num">{isAccess ? "Waived" : `-${usd(quote.waived)}`}</dd>
                  </div>
                ) : null}
              </dl>

              <div className="mt-5 flex items-end justify-between gap-4 border-t border-black/[0.06] pt-4">
                <span className="text-[15px] font-semibold text-[var(--g-ink)]">{isAccess || reward ? "Due today" : "Total"}</span>
                <span className="g-num text-[30px] leading-none font-semibold text-[var(--g-ink)]">{usd(quote.dueToday)}</span>
              </div>
              {quote.bonusAccount ? (
                <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--g-muted-ink)]">
                  Buy one, get one: the second account is issued free when your payment is confirmed. It takes the place of the account reset, so this order has no reset.
                </p>
              ) : null}
              {isAccess && quote.dueAfterPass > quote.dueToday ? (
                <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--g-muted-ink)]">
                  Then <b className="text-[var(--g-ink)]">{usd(quote.dueAfterPass - quote.dueToday)}</b>, due within {PERKS.accessActivationHours} hours of passing Phase 2. Nothing more if you do not pass.
                </p>
              ) : null}
            </div>

            <div className="border-b border-black/[0.06] p-5 sm:p-6">
              <p className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.1em] text-[var(--g-muted-ink)] uppercase">
                <Gift className="h-3.5 w-3.5" /> Included with this account
              </p>
              <ul className="mt-3 space-y-2.5">
                {perksLine.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-start gap-2.5 text-[13px] text-[var(--g-ink)]">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--g-emerald)]" strokeWidth={2} />
                    {text}
                  </li>
                ))}
                <li className="flex items-start gap-2.5 text-[13px] text-[var(--g-ink)]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--g-emerald)]" strokeWidth={2} />
                  {feeNote}
                </li>
              </ul>
            </div>

            <div className="p-5 sm:p-6">
              <label className="group flex cursor-pointer items-start gap-3">
                <span className="relative mt-0.5 flex items-center justify-center">
                  <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="peer sr-only" />
                  <span className="h-[18px] w-[18px] rounded-md bg-white ring-1 ring-black/20 transition-colors peer-checked:bg-[var(--g-ink)] peer-checked:ring-[var(--g-ink)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--g-emerald)]" />
                  <Check className="absolute h-3 w-3 text-[var(--g-lime)] opacity-0 transition-opacity peer-checked:opacity-100" strokeWidth={3} />
                </span>
                <span className="flex-1 text-[12.5px] leading-relaxed text-[var(--g-muted-ink)] select-none">
                  I have read the{" "}
                  <Link href={`/challenges/${program.key}#terms`} target="_blank" className="font-medium text-[var(--g-ink)] underline underline-offset-2">
                    {detail.name} program terms
                  </Link>
                  {reward ? (
                    <>
                      , the{" "}
                      <Link href="/contest#rules" target="_blank" className="font-medium text-[var(--g-ink)] underline underline-offset-2">
                        contest rules
                      </Link>
                    </>
                  ) : null}
                  , the{" "}
                  <Link href="/terms" target="_blank" className="font-medium text-[var(--g-ink)] underline underline-offset-2">
                    Terms of Service
                  </Link>{" "}
                  and the{" "}
                  <Link href="/refund-policy" target="_blank" className="font-medium text-[var(--g-ink)] underline underline-offset-2">
                    Refund Policy
                  </Link>
                  , and the details above match my government ID.
                </span>
              </label>

              <button type="button" onClick={checkout} disabled={!canPay} className={cn(btn.lime, "mt-6 w-full")}>
                {busy ? "Processing…" : reward ? "Claim my free account" : quote.dueToday > 0 ? `Pay ${usd(quote.dueToday)}` : "Get my account"}
              </button>
              {paidToday ? (
                <p role="alert" className="mt-3 text-center text-[12.5px] font-medium text-red-600">
                  The free account can&apos;t include anything paid today. Remove the paid extras to continue.
                </p>
              ) : null}
              {message ? <p className={cn("mt-4 text-center text-[13px] font-semibold", message.tone === "ok" ? "text-[var(--g-emerald)]" : "text-red-600")}>{message.text}</p> : null}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
