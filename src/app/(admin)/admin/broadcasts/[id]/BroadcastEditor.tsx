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
  type BroadcastDraft,
} from "@/lib/broadcasts";
import { cn } from "@/lib/utils";

type Action = "publish" | "archive" | "duplicate" | "delete";
type Confirmation = { action: "publish"; audience: number } | { action: "archive" | "delete" };

const actionSuccess = {
  publish: "Broadcast published",
  archive: "Broadcast archived",
  duplicate: "Draft duplicated",
  delete: "Broadcast deleted",
};

const confirmationLabels = {
  publish: { title: "Publish to all users?", button: "Publish broadcast" },
  archive: { title: "Archive broadcast?", button: "Archive broadcast" },
  delete: { title: "Delete broadcast?", button: "Delete broadcast" },
};

function confirmationMessage(confirmation: Confirmation) {
  if (confirmation.action === "publish") {
    return `${confirmation.audience.toLocaleString("en-US")} registered accounts can see this in their dashboard. New users can see it while it’s active.`;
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
  expires_at: record?.expires_at ? new Date(record.expires_at).toISOString().slice(0, 16) : "",
  pinned: record?.pinned ?? false,
});

async function requestBroadcast<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The broadcast request could not be completed. Please try again.");
  return data as T;
}

export function BroadcastEditor({ record, imageUrl, expired = false }: { record: BroadcastDraft | null; imageUrl: string | null; expired?: boolean }) {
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

  function update<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft((fields) => ({ ...fields, [key]: value }));
    setDirty(true);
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
    for (const [key, value] of Object.entries(draft)) data.set(key, String(value));
    if (draft.expires_at) data.set("expires_at", `${draft.expires_at}:00Z`);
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
    if (record?.status !== "draft" || dirty || locked) return;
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
    if (!record || locked) return;
    void perform(async () => {
      const result = await requestBroadcast<{ id: string }>(api, {
        method: "POST",
        headers: { "Content-Type": "application/json", [BROADCAST_ADMIN_HEADER]: "1" },
        body: JSON.stringify({ action, revision: record.revision }),
      });
      dialog.current?.close();
      toast.success(actionSuccess[action]);
      navigate(() => {
        if (action === "delete") router.replace(BROADCASTS_PATH);
        else if (action === "duplicate") router.push(`${BROADCASTS_PATH}/${result.id}`);
        else router.refresh();
      });
    });
  }

  const status = record?.status === "archived" ? "Archived" : isDraft ? "Draft" : expired ? "Expired" : "Published";
  const confirmationLabel = confirmation && confirmationLabels[confirmation.action];

  return (
    <div className="mx-auto max-w-7xl">
      <Link href={BROADCASTS_PATH} className="mb-4 inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--g-muted-ink)] hover:text-[var(--g-ink)]">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> All broadcasts
      </Link>
      <PageTitle lead={editing ? (record ? "Edit broadcast" : "New broadcast") : "Broadcast details"}
        lede={isDraft ? "Preview how your announcement will look before publishing to all registered users."
          : editingDetails && status === "Published" ? "Saving will update the announcement on user dashboards." : undefined}>
        <Chip tone={status === "Published" ? "emerald" : "neutral"}>{status}</Chip>
        {dirty && <span className="text-[12px] font-medium text-[var(--g-muted-ink)]">Unsaved changes</span>}
        {record && !editing && (
          <button type="button" disabled={locked} onClick={() => {
            setError("");
            setEditingDetails(true);
          }} className={cn(btn.lime, btn.sm)}>
            <Pencil aria-hidden="true" className="h-4 w-4" /> Edit broadcast
          </button>
        )}
        {record && !editingDetails && !dirty && (
          <button type="button" onClick={() => act("duplicate")} disabled={locked} className={cn(btn.light, btn.sm)}>
            <Copy aria-hidden="true" className="h-4 w-4" /> Duplicate as draft
          </button>
        )}
        {record?.status === "published" && !editingDetails && (
          <button type="button" disabled={locked} onClick={() => confirm("archive")} className={cn(btn.light, btn.sm)}>
            <Archive aria-hidden="true" className="h-4 w-4" /> Archive
          </button>
        )}
        {record && !editingDetails && (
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
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="broadcast-label" className={fieldLabel}>Button text <span className="font-normal">(optional)</span></label>
                    <input id="broadcast-label" value={draft.cta_label} onChange={(e) => update("cta_label", e.target.value)}
                      required={Boolean(draft.cta_url)} maxLength={BROADCAST_LIMITS.label} className={field()} placeholder="Explore challenges" />
                  </div>
                  <div>
                    <label htmlFor="broadcast-url" className={fieldLabel}>Button link</label>
                    <input id="broadcast-url" value={draft.cta_url} onChange={(e) => update("cta_url", e.target.value)}
                      required={Boolean(draft.cta_label)} maxLength={BROADCAST_LIMITS.url} className={field()} placeholder="/dashboard/new-challenge" />
                  </div>
                </div>
                <div className="grid items-end gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="broadcast-expiry" className={fieldLabel}>End time (UTC) <span className="font-normal">(optional)</span></label>
                    <input id="broadcast-expiry" type="datetime-local" value={draft.expires_at}
                      onChange={(e) => update("expires_at", e.target.value)} className={cn(field(), "min-w-0 max-w-full")} />
                    {record?.status === "published" && expired && (
                      <p className="mt-2 text-[12px] text-[var(--g-muted-ink)]">
                        Clearing the end time or choosing a future time will make this visible again when you save.
                      </p>
                    )}
                  </div>
                  <label className="flex min-h-12 cursor-pointer items-center gap-2 text-[13px] font-medium text-[var(--g-ink)]">
                    <input type="checkbox" checked={draft.pinned} onChange={(e) => update("pinned", e.target.checked)}
                      className="h-4 w-4 accent-[#1d6656]" /> Pin to top of Announcements
                  </label>
                </div>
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
                {record?.status === "draft" && (
                  <button type="button" disabled={locked || dirty || !record.body.trim()} onClick={review} className={cn(btn.lime, btn.sm)}>
                    <Send aria-hidden="true" className="h-4 w-4" /> Review & publish
                  </button>
                )}
                {!record && <span className="text-[12px] text-[var(--g-muted-ink)]">Save the draft to review the audience and publish.</span>}
                {record?.status === "draft" && !dirty && !record.body.trim() && <span className="text-[12px] text-[var(--g-muted-ink)]">Add a message before publishing.</span>}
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
            <BroadcastMessage content={editing ? draft : record!} imageUrl={visibleImage} publishedAt={record?.published_at} preview />
            {hasImage && !visibleImage && <p className="mt-2 text-sm text-[var(--g-muted-ink)]">The image is temporarily unavailable. Refresh to retry.</p>}
            {!editing && draft.expires_at && <p className="mt-3 text-[13px] text-[var(--g-muted-ink)]">End time {draft.expires_at.replace("T", " ")} UTC</p>}
          </div>
        </section>
      </div>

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
            {confirmation && confirmationMessage(confirmation)}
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
