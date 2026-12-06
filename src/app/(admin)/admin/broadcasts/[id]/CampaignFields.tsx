import { field, fieldLabel } from "@/components/dashboard/glass";
import type { BroadcastCouponOption, BroadcastDraft } from "@/lib/broadcasts";
import { cn } from "@/lib/utils";
import { audienceLabels, formatCampaignTime } from "../campaign-presentation";

type CampaignFieldsValue = Pick<BroadcastDraft, "audience" | "show_banner" | "coupon_id" | "offer_program_key" | "offer_account_size"> & {
  starts_at: string;
  expires_at: string;
};

type CampaignFieldsProps = {
  value: CampaignFieldsValue;
  couponOptions: BroadcastCouponOption[];
  expired: boolean;
  update: (fields: Partial<CampaignFieldsValue>) => void;
};

const selectStyle = cn(field(), "pr-3");
const helpStyle = "mt-2 text-[12px] leading-relaxed text-[var(--g-muted-ink)]";

const accountKey = (programKey: string | null, size: number | null) => programKey && size ? `${programKey}:${size}` : "";

export function CampaignFields({ value, couponOptions, expired, update }: CampaignFieldsProps) {
  const coupon = couponOptions.find((option) => option.id === value.coupon_id);
  const chosenKey = accountKey(value.offer_program_key, value.offer_account_size);
  const missingAccount = Boolean(chosenKey && !coupon?.accounts.some((account) => accountKey(account.programKey, account.accountSize) === chosenKey));
  return (
    <div className="space-y-4 border-t border-black/[0.08] pt-5">
      <h3 className="text-sm font-semibold text-[var(--g-ink)]">Campaign settings</h3>
      <div>
        <label htmlFor="broadcast-audience" className={fieldLabel}>Audience</label>
        <select id="broadcast-audience" value={value.audience} className={selectStyle}
          aria-describedby={value.audience === "affiliates" ? "broadcast-audience-help" : undefined}
          onChange={(e) => update({ audience: e.target.value as BroadcastDraft["audience"] })}>
          {Object.entries(audienceLabels).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
        {value.audience === "affiliates" && <p id="broadcast-audience-help" className={helpStyle}>
          Includes affiliates with referrals, active partners and active promoters.
        </p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="broadcast-start" className={fieldLabel}>Start time (IST) <span className="font-normal">(optional)</span></label>
          <input id="broadcast-start" type="datetime-local" value={value.starts_at} className={cn(field(), "min-w-0 max-w-full")}
            onChange={(e) => update({ starts_at: e.target.value })} aria-describedby="broadcast-start-help" />
          <p id="broadcast-start-help" className={helpStyle}>Leave blank to start when published.</p>
        </div>
        <div>
          <label htmlFor="broadcast-expiry" className={fieldLabel}>End time (IST) <span className="font-normal">(optional)</span></label>
          <input id="broadcast-expiry" type="datetime-local" value={value.expires_at} className={cn(field(), "min-w-0 max-w-full")}
            onChange={(e) => update({ expires_at: e.target.value })} min={value.starts_at || undefined}
            aria-describedby={expired ? "broadcast-expiry-help" : undefined} />
          {expired && (
            <p id="broadcast-expiry-help" className={helpStyle}>Clearing the end time or choosing a future time will make this visible again when you save.</p>
          )}
        </div>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--g-ink)]">
        <input type="checkbox" checked={value.show_banner} onChange={(e) => update({ show_banner: e.target.checked })}
          className="h-4 w-4 shrink-0 accent-[#1d6656]" /> Show a banner inside the dashboard
      </label>
      <div className="space-y-4 rounded-[18px] border border-black/[0.08] p-3.5">
        <div>
          <label htmlFor="broadcast-coupon" className={fieldLabel}>Checkout coupon <span className="font-normal">(optional)</span></label>
          <select id="broadcast-coupon" value={value.coupon_id ?? ""} className={selectStyle}
            onChange={(e) => update({ coupon_id: e.target.value || null, offer_program_key: null, offer_account_size: null })}>
            <option value="">No coupon</option>
            {value.coupon_id && !coupon && <option value={value.coupon_id} disabled>Saved coupon unavailable</option>}
            {couponOptions.map((option) => <option key={option.id} value={option.id}>{option.code}</option>)}
          </select>
          {coupon?.expires_at && <p className={helpStyle}>
            Coupon expires {formatCampaignTime(coupon.expires_at)}. A blank campaign end time uses this deadline.
          </p>}
          {value.coupon_id && !coupon && <p className={helpStyle}>Choose another coupon or clear the selection.</p>}
        </div>
        {value.coupon_id && (
          <div>
            <label htmlFor="broadcast-offer-account" className={fieldLabel}>Eligible plan and size</label>
            <select id="broadcast-offer-account" value={chosenKey} className={selectStyle} required
              onChange={(e) => {
                const account = coupon?.accounts.find((candidate) => accountKey(candidate.programKey, candidate.accountSize) === e.target.value);
                update({ offer_program_key: account?.programKey ?? null, offer_account_size: account?.accountSize ?? null });
              }}>
              <option value="">Choose a plan and size</option>
              {missingAccount && <option value={chosenKey} disabled>Saved plan and size unavailable</option>}
              {coupon?.accounts.map((account) => {
                const key = accountKey(account.programKey, account.accountSize);
                return <option key={key} value={key}>{account.label}</option>;
              })}
            </select>
            <p className={helpStyle}>Checkout checks and applies the coupon when the user follows the offer button.</p>
          </div>
        )}
      </div>
    </div>
  );
}
