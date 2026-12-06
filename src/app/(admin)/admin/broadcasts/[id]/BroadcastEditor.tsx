"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Archive, Copy, ImagePlus, Monitor, Pencil, Send, Smartphone, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import Link from "@/components/IntentLink";
import { BroadcastMessage } from "@/components/dashboard/BroadcastMessage";
import { Chip, PageTitle, Panel, PanelHead, btn, field, fieldLabel, segment } from "@/components/dashboard/glass";
import {
  BROADCASTS_PATH, BROADCAST_ADMIN_HEADER, BROADCAST_IMAGE_LIMIT, BROADCAST_IMAGE_TYPES, BROADCAST_LIMITS,
  type BroadcastCouponOption, type BroadcastDraft, type BroadcastStats,
} from "@/lib/broadcasts";
import { cn } from "@/lib/utils";
import { audienceLabels, campaignTimeInput, campaignTimeIso, formatCampaignTime, isCampaignScheduled } from "../campaign-presentation";
import { CampaignFields } from "./CampaignFields";

type Action = "publish" | "archive" | "duplicate" | "delete";
type Confirmation = { action: "publish"; audience: number } | { action: "archive" | "delete" };

const actionSuccess = {
  publish: "Broadcast published",
  archive: "Broadcast archived",
  duplicate: "Draft duplicated",
  delete: "Broadcast deleted",
};

const confirmationLabels = {
  publish: { title: "Publish broadcast?", button: "Publish broadcast" },
  archive: { title: "Archive broadcast?", button: "Archive broadcast" },
  delete: { title: "Delete broadcast?", button: "Delete broadcast" },
};

function confirmationMessage(confirmation: Confirmation, record: BroadcastDraft | null, scheduled: boolean) {
  if (confirmation.action === "publish") {
    const audience = `${confirmation.audience.toLocaleString("en-IN")} accounts match this audience now. Eligibility is checked when users open their dashboards.`;
    return scheduled && record?.starts_at ? `The broadcast starts ${formatCampaignTime(record.starts_at)}. ${audience}` : audience;
  }
  if (confirmation.action === "archive") {
    return "This will remove the announcement from user dashboards and notification bells. You can still view it in Broadcasts.";
  }
  return "Permanently remove this message from Broadcasts, user dashboards and notification bells. This cannot be undone.";
}

const getFields = (record: BroadcastDraft | null) => ({
  title: record?.title ?? "",
  body: record?.body ?? "",
  cta_label: record?.cta_label ?? "",
  cta_url: record?.cta_url ?? "",
  image_alt: record?.image_alt ?? "",
  audience: record?.audience ?? "all",
  starts_at: campaignTimeInput(record?.starts_at ?? null),
  expires_at: campaignTimeInput(record?.expires_at ?? null),
  show_banner: record?.show_banner ?? false,
  coupon_id: record?.coupon_id ?? null,
  offer_program_key: record?.offer_program_key ?? null,
  offer_account_size: record?.offer_account_size ?? null,
  pinned: record?.pinned ?? false,
});

function CampaignPerformance({ stats }: { stats: BroadcastStats }) {
  const metrics = [
    ["Eligible now", stats.eligible],
    ["Unique opens", stats.opens],
    ["Button clicks", stats.clicks],
    ["Confirmed purchases", stats.purchases],
  ] as const;
  return (
    <Panel className="mt-6">
      <PanelHead title="Campaign performance" />
      <dl className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[12px] font-medium text-[var(--g-muted-ink)]">{label}</dt>
            <dd className="g-num mt-1 break-words text-2xl font-semibold text-[var(--g-ink)]">{value.toLocaleString("en-IN")}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

async function requestBroadcast<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The broadcast request could not be completed. Please try again.");
  return data as T;
}

type BroadcastEditorProps = {
  record: BroadcastDraft | null;
  imageUrl: string | null;
  couponOptions: BroadcastCouponOption[];
  canPublish: boolean;
  stats?: BroadcastStats;
  expired?: boolean;
};

export function BroadcastEditor({ record, imageUrl, couponOptions, canPublish, stats, expired = false }: BroadcastEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState(() => getFields(record));
  const [dirty, setDirty] = useState(false);
  const [attachment, setAttachment] = useState<{ file: File; url: string } | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [preview, setPreview] = useState<"desktop" | "mobile">("desktop");
  const [busy, setBusy] = useState(false);
  const [navigating, navigate] = useTransition();
  const [editingDetails, setEditingDetails] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const locked = busy || navigating;
  const isDraft = !record || record.status === "draft";
  const editing = isDraft || editingDetails;
  const hasImage = Boolean(attachment || (record?.image_path && !removeImage));
  const visibleImage = attachment?.url ?? (removeImage ? null : imageUrl);
  const api = record ? `/api/admin/broadcasts/${record.id}` : "/api/admin/broadcasts";

  useEffect(() => {
    return () => { if (attachment) URL.revokeObjectURL(attachment.url); };
  }, [attachment]);

  useEffect(() => {
    if (confirmation && !dialog.current?.open) dialog.current?.showModal();
  }, [confirmation]);

  function updateFields(updated: Partial<typeof draft>) {
    setDraft((fields) => ({ ...fields, ...updated }));
    setDirty(true);
  }

  function update<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    updateFields({ [key]: value });
  }

  function attach(file: File | undefined) {
    if (!file) return;
    if (file.size === 0 || file.size > BROADCAST_IMAGE_LIMIT || !BROADCAST_IMAGE_TYPES.split(",").includes(file.type)) {
      setError("Choose a JPG, PNG or WebP image up to 3 MB.");
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setAttachment({ file, url: URL.createObjectURL(file) });
    setRemoveImage(false);
    setDirty(true);
    setError("");
  }

  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function cancelEditing() {
    setDraft(getFields(record));
    setDirty(false);
    setAttachment(null);
    setRemoveImage(false);
    setError("");
    setEditingDetails(false);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const data = new FormData();
    for (const [key, value] of Object.entries(draft)) data.set(key, String(value ?? ""));
    data.set("starts_at", campaignTimeIso(draft.starts_at, record?.starts_at));
    data.set("expires_at", campaignTimeIso(draft.expires_at, record?.expires_at));
    if (draft.coupon_id) data.set("cta_url", "");
    if (record) data.set("revision", String(record.revision));
    if (attachment) data.set("image", attachment.file);
    if (removeImage) data.set("remove_image", "true");

    void perform(async () => {
      const result = await requestBroadcast<{ id: string }>(api, {
        method: record ? "PATCH" : "POST", body: data, headers: { [BROADCAST_ADMIN_HEADER]: "1" },
      });
      toast.success(isDraft ? "Draft saved" : "Changes saved");
      navigate(() => {
        if (record) router.refresh();
        else router.replace(`${BROADCASTS_PATH}/${result.id}`);
      });
    });
  }

  function review() {
    if (!canPublish || record?.status !== "draft" || dirty || locked) return;
    void perform(async () => {
      const result = await requestBroadcast<{ audience: number; revision: number }>(api, { cache: "no-store" });
      if (result.revision !== record.revision) throw new Error("This draft has changed. Reopen it to review the latest version.");
      setConfirmation({ action: "publish", audience: result.audience });
    });
  }

  function confirm(action: "archive" | "delete") {
    setError("");
    setConfirmation({ action });
  }

  function act(action: Action) {
    if (!canPublish || !record || locked) return;
    void perform(async () => {
      const result = await requestBroadcast<{ id: string }>(api, {
        method: "POST",
        headers: { "Content-Type": "application/json", [BROADCAST_ADMIN_HEADER]: "1" },
        body: JSON.stringify({ action, revision: record.revision }),
      });
      dialog.current?.close();
      toast.success(action === "publish" && isCampaignScheduled(record.starts_at) ? "Broadcast scheduled" : actionSuccess[action]);
      navigate(() => {
        if (action === "delete") router.replace(BROADCASTS_PATH);
        else if (action === "duplicate") router.push(`${BROADCASTS_PATH}/${result.id}`);
        else router.refresh();
      });
    });
  }

  const scheduled = isCampaignScheduled(record?.starts_at ?? null);
  const status = record?.status === "archived" ? "Archived" : isDraft ? "Draft" : expired ? "Expired" : scheduled ? "Scheduled" : "Published";
  const confirmationLabel = confirmation?.action === "publish" && scheduled
    ? { title: "Schedule broadcast?", button: "Schedule broadcast" }
    : confirmation && confirmationLabels[confirmation.action];
  const savedCoupon = couponOptions.find((option) => option.id === record?.coupon_id);
  const savedAccount = savedCoupon?.accounts.find((account) =>
    account.programKey === record?.offer_program_key && account.accountSize === record?.offer_account_size
  );

  return (
    <div className="mx-auto max-w-7xl">
      <Link href={BROADCASTS_PATH} className="mb-4 inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--g-muted-ink)] hover:text-[var(--g-ink)]">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> All broadcasts
      </Link>
      <PageTitle lead={editing ? (record ? "Edit broadcast" : "New broadcast") : "Broadcast details"}
        lede={isDraft ? "Choose an audience, set the timing and preview the announcement."
          : editingDetails && status === "Published" ? "Saving will update the announcement on user dashboards." : undefined}>
        <Chip tone={status === "Published" ? "emerald" : "neutral"}>{status}</Chip>
        {dirty && <span className="text-[12px] font-medium text-[var(--g-muted-ink)]">Unsaved changes</span>}
        {canPublish && record && !editing && (
          <button type="button" disabled={locked} onClick={() => {
            setError("");
            setEditingDetails(true);
          }} className={cn(btn.lime, btn.sm)}>
            <Pencil aria-hidden="true" className="h-4 w-4" /> Edit broadcast
          </button>
        )}
        {canPublish && record && !editingDetails && !dirty && (
          <button type="button" onClick={() => act("duplicate")} disabled={locked} className={cn(btn.light, btn.sm)}>
            <Copy aria-hidden="true" className="h-4 w-4" /> Duplicate as draft
          </button>
        )}
        {canPublish && record?.status === "published" && !editingDetails && (
          <button type="button" disabled={locked} onClick={() => confirm("archive")} className={cn(btn.light, btn.sm)}>
            <Archive aria-hidden="true" className="h-4 w-4" /> Archive
          </button>
        )}
        {canPublish && record && !editingDetails && (
          <button type="button" disabled={locked} onClick={() => confirm("delete")}
            className={cn(btn.light, btn.sm, "text-[#aa2525] hover:text-[#791717]")}>
            <Trash2 aria-hidden="true" className="h-4 w-4" /> Delete broadcast
          </button>
        )}
      </PageTitle>

      {error && !confirmation && <p role="alert" className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className={cn("grid items-start gap-5", editing ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]" : "max-w-3xl")}>
        {editing && (
          <Panel>
            <PanelHead title="Compose message">
              <a href="#broadcast-preview" className="text-[13px] font-semibold text-[var(--g-emerald)] xl:hidden">Go to preview</a>
            </PanelHead>
            <form onSubmit={save}>
              <fieldset disabled={locked} className="min-w-0 space-y-5 px-5 py-5 sm:px-6">
                <div>
                  <label htmlFor="broadcast-title" className={fieldLabel}>Title</label>
                  <input id="broadcast-title" value={draft.title} onChange={(e) => update("title", e.target.value)}
                    maxLength={BROADCAST_LIMITS.title} required className={field()} placeholder="e.g. 50% off selected challenges" />
                </div>
                <div>
                  <label htmlFor="broadcast-body" className={fieldLabel}>Message</label>
                  <textarea id="broadcast-body" value={draft.body} onChange={(e) => update("body", e.target.value)}
                    maxLength={BROADCAST_LIMITS.body} required={!isDraft} rows={5} className={cn(field(), "h-auto! resize-y py-3")}
                    placeholder="Share the offer, the code and when it ends." />
                </div>
                <div className="rounded-[18px] border border-dashed border-black/15 px-3.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--g-ink)]">
                      <ImagePlus aria-hidden="true" className="h-4 w-4" /> Announcement image
                    </span>
                    {hasImage && <button type="button" className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-semibold text-[var(--g-muted-ink)] hover:text-[var(--g-ink)]" onClick={() => {
                      setAttachment(null);
                      setRemoveImage(true);
                      if (fileInput.current) fileInput.current.value = "";
                      update("image_alt", "");
                    }}><X aria-hidden="true" className="h-3.5 w-3.5" /> Remove image</button>}
                  </div>
                  <input ref={fileInput} id="broadcast-image" aria-label="Announcement image" type="file" accept={BROADCAST_IMAGE_TYPES}
                    onChange={(e) => attach(e.target.files?.[0])}
                    className="mt-3 block max-w-full text-[13px] text-[var(--g-muted-ink)] file:mr-2 file:cursor-pointer file:rounded-full file:border-0 file:bg-white file:px-3 file:py-2 file:font-semibold file:text-[var(--g-ink)]" />
                  <p className="mt-1.5 text-[12px] text-[var(--g-muted-ink)]">JPG, PNG or WebP, up to 3 MB.</p>
                  {hasImage && (
                    <div className="mt-3">
                      <label htmlFor="broadcast-alt" className={fieldLabel}>Image description</label>
                      <input id="broadcast-alt" value={draft.image_alt} onChange={(e) => update("image_alt", e.target.value)} required
                        maxLength={BROADCAST_LIMITS.alt} className={field()} placeholder="Describe the image for screen readers" />
                    </div>
                  )}
                </div>
                <CampaignFields value={draft} couponOptions={couponOptions} update={updateFields}
                  expired={record?.status === "published" && expired} />
                <div className={cn("grid gap-3", !draft.coupon_id && "sm:grid-cols-2")}>
                  <div>
                    <label htmlFor="broadcast-label" className={fieldLabel}>Button text {!draft.coupon_id && <span className="font-normal">(optional)</span>}</label>
                    <input id="broadcast-label" value={draft.cta_label} onChange={(e) => update("cta_label", e.target.value)}
                      required={Boolean(draft.coupon_id || draft.cta_url)} maxLength={BROADCAST_LIMITS.label} className={field()}
                      placeholder={draft.coupon_id ? "Claim offer" : "Explore challenges"} />
                  </div>
                  {!draft.coupon_id && <div>
                    <label htmlFor="broadcast-url" className={fieldLabel}>Button link</label>
                    <input id="broadcast-url" value={draft.cta_url} onChange={(e) => update("cta_url", e.target.value)}
                      required={Boolean(draft.cta_label)} maxLength={BROADCAST_LIMITS.url} className={field()} placeholder="/dashboard/new-challenge" />
                  </div>}
                </div>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--g-ink)]">
                  <input type="checkbox" checked={draft.pinned} onChange={(e) => update("pinned", e.target.checked)}
                    className="h-4 w-4 accent-[#1d6656]" /> Pin to top of Announcements
                </label>
              </fieldset>
              <div className="flex flex-wrap items-center gap-2 border-t border-black/5 px-5 py-4 sm:px-6">
                <button type="submit" disabled={locked || Boolean(record && !dirty)} className={cn(record && !dirty ? btn.light : btn.lime, btn.sm)}>
                  {isDraft ? "Save draft" : "Save changes"}
                </button>
                {editingDetails && (
                  <button type="button" disabled={locked} onClick={cancelEditing} className={cn(btn.light, btn.sm)}>
                    Cancel editing
                  </button>
                )}
                {canPublish && record?.status === "draft" && (
                  <button type="button" disabled={locked || dirty || !record.body.trim()} onClick={review} className={cn(btn.lime, btn.sm)}>
                    <Send aria-hidden="true" className="h-4 w-4" /> Review & publish
                  </button>
                )}
                {canPublish && !record && <span className="text-[12px] text-[var(--g-muted-ink)]">Save the draft to review the audience and publish.</span>}
                {!canPublish && <span className="text-[12px] text-[var(--g-muted-ink)]">A Super Admin can review and publish saved drafts.</span>}
                {canPublish && record?.status === "draft" && !dirty && !record.body.trim() && <span className="text-[12px] text-[var(--g-muted-ink)]">Add a message before publishing.</span>}
              </div>
            </form>
          </Panel>
        )}
        <section id="broadcast-preview" aria-label={editing ? "Announcement preview" : "Announcement"} className="min-w-0 scroll-mt-20">
          {editing && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--g-ink)]">Preview</h2>
              <div className={segment.wrap} aria-label="Preview format">
                <button type="button" aria-pressed={preview === "desktop"} className={segment.item(preview === "desktop")} onClick={() => setPreview("desktop")}>
                  <Monitor aria-hidden="true" className="h-4 w-4" /> Desktop
                </button>
                <button type="button" aria-pressed={preview === "mobile"} className={segment.item(preview === "mobile")} onClick={() => setPreview("mobile")}>
                  <Smartphone aria-hidden="true" className="h-4 w-4" /> Mobile
                </button>
              </div>
            </div>
          )}
          <div className={cn("w-full", editing && preview === "mobile" && "mx-auto max-w-[365px]")}>
            <BroadcastMessage content={draft} imageUrl={visibleImage} publishedAt={record?.published_at}
              hasCouponOffer={Boolean(draft.coupon_id)} preview />
            {hasImage && !visibleImage && <p className="mt-2 text-sm text-[var(--g-muted-ink)]">The image is temporarily unavailable. Refresh to retry.</p>}
          </div>
        </section>
      </div>
      {!editing && record && (
        <Panel className="mt-6 max-w-3xl">
          <PanelHead title="Campaign settings" />
          <dl className="grid gap-4 p-5 text-[13px] sm:grid-cols-2">
            <div><dt className="text-[var(--g-muted-ink)]">Audience</dt><dd className="font-semibold">{audienceLabels[record.audience]}</dd></div>
            <div><dt className="text-[var(--g-muted-ink)]">Dashboard banner</dt><dd className="font-semibold">{record.show_banner ? "On" : "Off"}</dd></div>
            <div><dt className="text-[var(--g-muted-ink)]">Start time</dt><dd className="font-semibold">{record.starts_at ? formatCampaignTime(record.starts_at) : "When published"}</dd></div>
            <div><dt className="text-[var(--g-muted-ink)]">End time</dt><dd className="font-semibold">{record.expires_at ? formatCampaignTime(record.expires_at) : "No end time"}</dd></div>
            {record.coupon_id && (
              <div className="sm:col-span-2">
                <dt className="text-[var(--g-muted-ink)]">Checkout coupon</dt>
                <dd className="font-semibold">{savedCoupon?.code ?? "Saved coupon unavailable"}{savedAccount ? ` · ${savedAccount.label}` : ""}</dd>
              </div>
            )}
          </dl>
        </Panel>
      )}
      {stats && !editingDetails && <div className="max-w-3xl"><CampaignPerformance stats={stats} /></div>}

      <dialog ref={dialog} aria-labelledby="broadcast-confirm-title" aria-describedby="broadcast-confirm-copy"
        onClose={() => setConfirmation(null)}
        onCancel={(event) => { if (locked) event.preventDefault(); }}
        className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-[24px] bg-[#f7faf9] p-0 text-[#121816] shadow-2xl backdrop:bg-[#0e1110]/55 backdrop:backdrop-blur-sm">
        <div className="p-5 sm:p-6">
          <h2 id="broadcast-confirm-title" className="text-xl font-semibold tracking-tight">
            {confirmationLabel?.title}
          </h2>
          <p className="mt-2 break-words text-sm font-semibold">{record?.title}</p>
          <p id="broadcast-confirm-copy" className="mt-2 text-sm leading-relaxed text-[#414d48]">
            {confirmation && confirmationMessage(confirmation, record, scheduled)}
          </p>
          {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus disabled={locked} onClick={() => dialog.current?.close()} className={cn(btn.light, btn.sm)}>Cancel</button>
            {confirmation && <button type="button" disabled={locked} onClick={() => act(confirmation.action)}
              className={cn(confirmation.action === "delete" ? btn.ink : btn.lime, btn.sm,
                confirmation.action === "delete" && "bg-[#aa2525] text-white hover:bg-[#891b1b]")}>
              {confirmationLabel?.button}
            </button>}
          </div>
        </div>
      </dialog>
    </div>
  );
}
