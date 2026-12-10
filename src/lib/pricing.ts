import { addOns, isResetIncluded, type AddOnKey, type ProgramKey, type PurchasedAddOnKey } from "@/data/programs";
import type { CouponEligibility } from "@/lib/coupon-eligibility";

/**
 * Order pricing. Pure and shared: the checkout form calls it to show the
 * total, and the server calls it again with values read from Supabase to
 * decide what is actually charged. The browser never sets a price.
 */

export interface CouponInfo {
  code: string;
  discountPct: number;
  /** A "free evaluation" coupon covers the order apart from the paid $5K reset. */
  freeEvaluation: boolean;
  /** Add-ons this coupon includes at no charge. */
  grantsAddons: string[];
  eligibility: CouponEligibility;
  /**
   * Buy one, get one: a second account of the same program and size comes free once the order is
   * paid. It takes the place of the account reset, so the order carries no reset.
   */
  bonusAccount?: boolean;
}

export interface QuoteLine {
  key: AddOnKey;
  label: string;
  amount: number;
  /** Included with the account or granted by a coupon. */
  free?: boolean;
}

export interface Quote {
  programKey: ProgramKey;
  size: number;
  base: number;
  addOns: QuoteLine[];
  /** Entitlements stored on the purchase, including an automatically included reset. */
  addOnKeys: PurchasedAddOnKey[];
  platformFee: number;
  discount: number;
  couponCode: string | null;
  /** full price of the order */
  total: number;
  /** what the checkout charges now */
  dueToday: number;
  /** Access only: charged after the evaluation is passed */
  dueAfterPass: number;
  /** Contest reward: the start fee it covers (Access: the upfront fee; other programs: the challenge fee). */
  waived: number;
  /** Buy one, get one: a second account of this program and size comes free, with no account reset. */
  bonusAccount: boolean;
}

const money = (n: number) => Math.round(n * 100) / 100;

export function buildQuote(input: {
  programKey: ProgramKey;
  size: number;
  /** fee for this program and size */
  base: number;
  addOnKeys: string[];
  platformExtraPct?: number;
  coupon?: CouponInfo | null;
  /** Access: pay `upfrontFee` now and the rest after passing */
  payAfterPass?: boolean;
  upfrontFee?: number | null;
  /**
   * Contest reward: the start fee is not charged. For Access that is the upfront fee, and the full
   * total stays due after passing; for other programs it is the challenge fee itself. Anything else
   * still due today (a paid $5K reset, paid add-ons on other programs) is left in dueToday, and the
   * reward checkout refuses such orders.
   */
  startFeeWaived?: boolean;
}): Quote {
  const { programKey, size, base } = input;
  const coupon = input.coupon ?? null;
  const bonusAccount = Boolean(coupon?.bonusAccount);
  const granted = new Set(coupon?.grantsAddons ?? []);
  if (isResetIncluded(size) && !bonusAccount) granted.add("free-retry");
  else granted.delete("free-retry");
  const wanted = new Set<string>([...input.addOnKeys, ...granted]);
  // Buy one, get one: the free second account takes the place of the reset, included or paid.
  if (bonusAccount) wanted.delete("free-retry");

  const lines: QuoteLine[] = addOns
    .filter((a) => wanted.has(a.key) && a.appliesTo.includes(programKey))
    .map((a) => {
      const free = granted.has(a.key);
      return { key: a.key, label: a.label, amount: free ? 0 : money((base * a.feePct) / 100), free };
    });

  const platformFee = money((base * (input.platformExtraPct ?? 0)) / 100);
  const gross = base + lines.reduce((s, l) => s + l.amount, 0) + platformFee;
  const paidResetFee = lines.find((line) => line.key === "free-retry")?.amount ?? 0;

  let discount = 0;
  if (coupon) {
    const discountable = gross - paidResetFee;
    discount = coupon.freeEvaluation || coupon.discountPct >= 100
      ? discountable
      : Math.min(discountable, money((base * coupon.discountPct) / 100));
  }
  const total = money(Math.max(0, gross - discount));

  const upfront = input.payAfterPass ? Math.max(0, Number(input.upfrontFee ?? 0)) : 0;
  const waived = input.startFeeWaived ? money(Math.min(input.payAfterPass ? upfront : base, total)) : 0;
  const dueToday = input.payAfterPass
    ? money(Math.min((input.startFeeWaived ? 0 : upfront) + paidResetFee, total))
    : money(Math.max(0, total - waived));
  const dueAfterPass = input.payAfterPass ? total : 0;

  return {
    programKey,
    size,
    base,
    addOns: lines,
    addOnKeys: lines.map((line) =>
      line.key === "free-retry" && line.free ? "free-retry-included" : line.key,
    ),
    platformFee,
    discount,
    couponCode: coupon?.code ?? null,
    total,
    dueToday,
    dueAfterPass,
    waived,
    bonusAccount,
  };
}
