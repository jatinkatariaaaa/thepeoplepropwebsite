"use client";

import { useState, useMemo } from "react";
import { ReviewQueue } from "@/components/admin/ReviewQueue";
import { AdminTable } from "@/components/admin/AdminTable";
import { AdminModal } from "@/components/admin/AdminModal";
import { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { Clock, CircleCheck as CheckCircle, Circle as XCircle, CircleAlert as AlertCircle, RefreshCw, Eye, FileText, MapPin, User, MessageSquare, Check, X, Upload, Shield, ShieldCheck, ShieldAlert, Search, ListFilter as Filter } from "lucide-react";
import { toast } from "sonner";

type CleanupStatus = "removed" | "pending";

interface CleanupResult {
  id: string;
  status: CleanupStatus;
}

interface KycDoc {
  id: string;
  user_id: string;
  document_type: string;
  document_number: string | null;
  country: string | null;
  front_image_url: string | null;
  back_image_url: string | null;
  selfie_image_url: string | null;
  status: string;
  rejection_reason: string | null;
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  bulk_eligible: boolean;
  has_hosted_files: boolean;
  storage_cleanup_requested_at: string | null;
  storage_cleanup_completed_at: string | null;
  profiles: { id: string; email: string; display_name: string } | null;
}

interface KycClientProps {
  initialDocuments: KycDoc[];
}

const statusConfig: Record<string, { label: string; icon: any; className: string }> = {
  pending: { label: "Pending", icon: Clock, className: "bg-amber-50 text-amber-700 border-amber-200" },
  approved: { label: "Approved", icon: CheckCircle, className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "Rejected", icon: XCircle, className: "bg-red-50 text-red-700 border-red-200" },
  expired: { label: "Expired", icon: AlertCircle, className: "bg-slate-100 text-slate-600 border-slate-200" },
  reupload_requested: { label: "Re-upload", icon: RefreshCw, className: "bg-sky-50 text-sky-700 border-sky-200" },
};

const docTypeLabels: Record<string, string> = {
  passport: "Passport",
  national_id: "National ID",
  driving_license: "Driving License",
  address_proof: "Address Proof",
  selfie: "Selfie",
};

function applyCleanupStatus(document: KycDoc, status?: CleanupStatus): KycDoc {
  if (!status) return document;
  const now = new Date().toISOString();
  return {
    ...document,
    storage_cleanup_requested_at: document.storage_cleanup_requested_at ?? now,
    ...(status === "removed" ? {
      storage_cleanup_completed_at: document.storage_cleanup_completed_at ?? now,
      front_image_url: null,
      back_image_url: null,
      selfie_image_url: null,
    } : {}),
  };
}

function ArchiveConfirmation({ checked, disabled, onChange, alreadyApproved = false }: {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  alreadyApproved?: boolean;
}) {
  return (
    <label className="mt-4 flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper-2)] p-3 text-sm text-[var(--ink-950)]">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink-950)]"
      />
      <span>
        I saved readable copies of all these KYC files in our secure offline archive. {alreadyApproved
          ? "Permanently remove the hosted copies."
          : "Permanently remove the hosted copies after approval."}
      </span>
    </label>
  );
}

export function KycClient({ initialDocuments }: KycClientProps) {
  const [documents, setDocuments] = useState<KycDoc[]>(initialDocuments);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [bulkDocumentIds, setBulkDocumentIds] = useState<string[] | null>(null);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [archiveConfirmed, setArchiveConfirmed] = useState(false);
  const eligibleIds = documents.filter((document) => document.status === "pending" && document.bulk_eligible)
    .map((document) => document.id);
  const bulkCount = bulkDocumentIds?.length ?? 0;
  const bulkLabel = `${bulkCount} ${bulkCount === 1 ? "request" : "requests"}`;

  // Modal states
  const [selectedDoc, setSelectedDoc] = useState<KycDoc | null>(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [existingArchiveConfirmed, setExistingArchiveConfirmed] = useState<boolean | null>(null);
  const [isActionModalOpen, setIsActionModalOpen] = useState(false);
  const [actionType, setActionType] = useState<"approve" | "reject" | "reupload" | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const canArchiveSingle = actionType === "approve" && selectedDoc?.status === "pending" && selectedDoc.bulk_eligible;
  const selectedCleanupPending = selectedDoc?.storage_cleanup_requested_at && !selectedDoc.storage_cleanup_completed_at;
  const canRemoveExistingFiles = selectedDoc?.status === "approved"
    && selectedDoc.has_hosted_files && !selectedDoc.storage_cleanup_requested_at;

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (typeFilter !== "all" && d.document_type !== typeFilter) return false;
      if (searchQuery) {
        const s = searchQuery.toLowerCase();
        const name = (d.profiles?.display_name || "").toLowerCase();
        const email = (d.profiles?.email || "").toLowerCase();
        const docNum = (d.document_number || "").toLowerCase();
        return name.includes(s) || email.includes(s) || docNum.includes(s);
      }
      return true;
    });
  }, [documents, statusFilter, typeFilter, searchQuery]);

  const handleAction = async () => {
    if (!selectedDoc || !actionType) return;

    const newStatus =
      actionType === "approve" ? "approved" :
      actionType === "reject" ? "rejected" :
      "reupload_requested";

    setLoading(selectedDoc.id);
    try {
      const res = await fetch("/api/admin/kyc", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: selectedDoc.id,
          status: newStatus,
          rejectionReason: actionType === "reject" ? rejectionReason : undefined,
          adminNotes: adminNotes || undefined,
          action: actionType,
          archiveConfirmed: Boolean(canArchiveSingle && archiveConfirmed),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update");

      const cleanup: CleanupResult[] = data.cleanup ?? [];
      const cleanupStatus = cleanup.find((item) => item.id === selectedDoc.id)?.status;
      toast.success(cleanupStatus === "removed" ? "Document approved and hosted files removed" : `Document ${newStatus.replace("_", " ")}`);
      if (cleanupStatus === "pending") {
        toast.info("Approval saved. Hosted file removal is still pending.");
      }
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === selectedDoc.id
            ? applyCleanupStatus({
                ...d,
                status: newStatus,
                rejection_reason: actionType === "reject" ? rejectionReason : d.rejection_reason,
                admin_notes: adminNotes || d.admin_notes,
                reviewed_at: new Date().toISOString(),
              }, cleanupStatus)
            : d
        )
      );
      setIsActionModalOpen(false);
      setRejectionReason("");
      setAdminNotes("");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(null);
    }
  };

  const openViewModal = (doc: KycDoc) => {
    setExistingArchiveConfirmed(null);
    setSelectedDoc(doc);
    setIsViewModalOpen(true);
  };

  async function removeHostedFiles(documentId: string, confirmArchive = false) {
    if (loading !== null) return;
    setLoading(documentId);
    try {
      const response = await fetch("/api/admin/kyc/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId, archiveConfirmed: confirmArchive }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not remove hosted files");
      const cleanup: CleanupResult[] = result.cleanup ?? [];
      const status = cleanup.find((item) => item.id === documentId)?.status;
      setDocuments((current) => current.map((record) => record.id === documentId ? applyCleanupStatus(record, status) : record));
      setSelectedDoc((current) => current?.id === documentId ? applyCleanupStatus(current, status) : current);
      setExistingArchiveConfirmed(null);
      if (status === "removed") toast.success("Hosted files removed");
      else toast.info("Hosted file removal is still pending");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove hosted files");
    } finally {
      setLoading(null);
    }
  }

  async function approveBatch() {
    if (!bulkDocumentIds?.length || bulkApproving) return;

    setBulkApproving(true);
    try {
      const response = await fetch("/api/admin/kyc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentIds: bulkDocumentIds, archiveConfirmed }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not approve the KYC requests");

      const approved: { id: string; reviewed_at: string }[] = result.approved;
      const cleanup: CleanupResult[] = result.cleanup ?? [];
      const cleanupById = new Map(cleanup.map((item) => [item.id, item.status]));
      const decisions = new Map(approved.map((document) => [document.id, document.reviewed_at]));
      const attempted = new Set(bulkDocumentIds);
      setDocuments((current) => current.map((document) => {
        const reviewedAt = decisions.get(document.id);
        if (reviewedAt) {
          return applyCleanupStatus(
            { ...document, status: "approved", reviewed_at: reviewedAt, rejection_reason: null, bulk_eligible: false },
            cleanupById.get(document.id),
          );
        }
        return attempted.has(document.id) ? { ...document, bulk_eligible: false } : document;
      }));
      setBulkDocumentIds(null);
      if (result.skippedCount) {
        toast.info(`${approved.length} approved, ${result.skippedCount} skipped. Refresh to see the latest queue.`);
      } else {
        toast.success(`${approved.length} ${approved.length === 1 ? "request" : "requests"} approved`);
      }
      if (cleanup.length) {
        const removed = cleanup.filter((item) => item.status === "removed").length;
        const waiting = cleanup.length - removed;
        toast.info(waiting ? `${removed} hosted file sets removed, ${waiting} still pending` : `Hosted files removed for ${removed} ${removed === 1 ? "request" : "requests"}`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not approve the KYC requests");
    } finally {
      setBulkApproving(false);
    }
  }

  const openActionModal = (doc: KycDoc, action: "approve" | "reject" | "reupload") => {
    setSelectedDoc(doc);
    setActionType(action);
    setRejectionReason(doc.rejection_reason || "");
    setAdminNotes(doc.admin_notes || "");
    setArchiveConfirmed(false);
    setIsActionModalOpen(true);
  };

  const columns: ColumnDef<KycDoc>[] = [
    {
      accessorKey: "profiles",
      header: "User",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[var(--ink-950)]">{row.original.profiles?.display_name || "—"}</p>
          <p className="text-xs text-[var(--ink-400)]">{row.original.profiles?.email}</p>
        </div>
      ),
    },
    {
      accessorKey: "document_type",
      header: "Document",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[var(--ink-400)]" />
          <span className="text-sm font-medium">{docTypeLabels[row.original.document_type] || row.original.document_type}</span>
        </div>
      ),
    },
    {
      accessorKey: "country",
      header: "Country",
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[var(--ink-400)]" />
          <span className="text-sm">{row.original.country || "—"}</span>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const config = statusConfig[row.original.status] || statusConfig.pending;
        const Icon = config.icon;
        return (
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${config.className}`}>
            <Icon className="w-3.5 h-3.5" />
            {config.label}
          </span>
        );
      },
    },
    {
      accessorKey: "created_at",
      header: "Submitted",
      cell: ({ row }) => (
        <span className="text-sm text-[var(--ink-500)]">
          {format(new Date(row.original.created_at), "MMM dd, yyyy HH:mm")}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const doc = row.original;
        const isPending = doc.status === "pending" || doc.status === "reupload_requested";
        return (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => openViewModal(doc)}
              className="p-1.5 text-[var(--ink-400)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] rounded-lg transition-colors"
              title="View Details"
            >
              <Eye className="w-4 h-4" />
            </button>
            {isPending && (
              <>
                <button
                  onClick={() => openActionModal(doc, "approve")}
                  disabled={loading === doc.id}
                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50"
                  title="Approve"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  onClick={() => openActionModal(doc, "reject")}
                  disabled={loading === doc.id}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                  title="Reject"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  onClick={() => openActionModal(doc, "reupload")}
                  disabled={loading === doc.id}
                  className="p-1.5 text-sky-600 hover:bg-sky-50 rounded-lg transition-colors disabled:opacity-50"
                  title="Request Re-upload"
                >
                  <Upload className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          { key: "pending", label: "Pending", icon: Clock, color: "text-amber-600", bg: "bg-amber-50" },
          { key: "approved", label: "Approved", icon: CheckCircle, color: "text-emerald-600", bg: "bg-emerald-50" },
          { key: "rejected", label: "Rejected", icon: XCircle, color: "text-red-600", bg: "bg-red-50" },
          { key: "expired", label: "Expired", icon: AlertCircle, color: "text-slate-500", bg: "bg-slate-50" },
          { key: "reupload_requested", label: "Re-upload", icon: RefreshCw, color: "text-sky-600", bg: "bg-sky-50" },
        ].map((stat) => {
          const Icon = stat.icon;
          const count = documents.filter((document) => document.status === stat.key).length;
          const isActive = statusFilter === stat.key;
          return (
            <button
              key={stat.key}
              onClick={() => setStatusFilter(isActive ? "all" : stat.key)}
              className={`p-4 rounded-2xl border transition-all text-left ${
                isActive
                  ? "border-[var(--ink-950)] bg-[var(--ink-950)] text-white shadow-md"
                  : "border-[var(--border)] bg-white hover:border-[var(--ink-300)]"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <Icon className={`w-5 h-5 ${isActive ? "text-white" : stat.color}`} />
                <span className={`text-2xl font-bold ${isActive ? "text-white" : "text-[var(--ink-950)]"}`}>
                  {count}
                </span>
              </div>
              <p className={`text-xs font-medium ${isActive ? "text-white/70" : "text-[var(--ink-500)]"}`}>
                {stat.label}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-400)]" />
          <input
            type="text"
            placeholder="Search by name, email, or document number..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 bg-white border border-[var(--border)] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ink-950)]/10 focus:border-[var(--ink-950)] transition-all"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-[var(--ink-400)]" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2.5 bg-white border border-[var(--border)] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ink-950)]/10"
          >
            <option value="all">All Types</option>
            <option value="passport">Passport</option>
            <option value="national_id">National ID</option>
            <option value="driving_license">Driving License</option>
            <option value="address_proof">Address Proof</option>
            <option value="selfie">Selfie</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => { setArchiveConfirmed(false); setBulkDocumentIds(eligibleIds); }}
          disabled={!eligibleIds.length || Boolean(loading) || bulkApproving}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--ink-950)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 sm:ml-auto"
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Approve All ({eligibleIds.length})
        </button>
      </div>

      {/* Table */}
      <ReviewQueue rows={filteredDocs} title="Applications" action="Review documents" onReview={openViewModal}
        summary={d => docTypeLabels[d.document_type] || d.document_type}
        details={d => [
          ["Document", docTypeLabels[d.document_type] || d.document_type],
          ["Country", d.country || "—"],
          ["Submitted", format(new Date(d.created_at), "MMM d, yyyy")],
          ["Expires", d.expires_at ? format(new Date(d.expires_at), "MMM d, yyyy") : "—"],
          ["Hosted files", d.storage_cleanup_completed_at ? "Removed" : d.has_hosted_files ? "On file" : "—"],
        ]}>
        <AdminTable data={filteredDocs} columns={columns} pageSize={15} />
      </ReviewQueue>

      <AdminModal
        isOpen={Boolean(bulkDocumentIds)}
        onClose={() => { if (!bulkApproving) setBulkDocumentIds(null); }}
        title="Approve all eligible KYC requests?"
        size="sm"
      >
        <p className="text-sm text-[var(--ink-600)]">
          Confirm you’ve reviewed the documents in this batch.
          Approval marks the users as verified for payouts.
        </p>
        <ArchiveConfirmation checked={archiveConfirmed} disabled={bulkApproving} onChange={setArchiveConfirmed} />
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={() => setBulkDocumentIds(null)}
            disabled={bulkApproving}
            className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void approveBatch()}
            disabled={bulkApproving}
            className="rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {bulkApproving ? "Approving…" : `Approve ${bulkLabel}`}
          </button>
        </div>
      </AdminModal>

      {/* View Document Modal */}
      <AdminModal
        isOpen={isViewModalOpen}
        onClose={() => setIsViewModalOpen(false)}
        title="KYC Document Details"
        size="lg"
      >
        {selectedDoc && (
          <div className="space-y-6">
            {/* User Info */}
            <div className="flex items-start gap-4 p-4 bg-[var(--paper-2)] rounded-xl">
              <div className="w-10 h-10 rounded-full bg-[var(--ink-950)] flex items-center justify-center text-white font-bold">
                {(selectedDoc.profiles?.display_name || "?").charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-semibold text-[var(--ink-950)]">{selectedDoc.profiles?.display_name || "Unknown"}</p>
                <p className="text-sm text-[var(--ink-500)]">{selectedDoc.profiles?.email}</p>
                <p className="text-xs text-[var(--ink-400)] mt-1">User ID: {selectedDoc.user_id}</p>
              </div>
            </div>

            {/* Document Info */}
            <div className="grid grid-cols-2 gap-4">
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Document Type</p>
                <p className="font-semibold text-[var(--ink-950)]">{docTypeLabels[selectedDoc.document_type]}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Status</p>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${
                  statusConfig[selectedDoc.status]?.className || statusConfig.pending.className
                }`}>
                  {(statusConfig[selectedDoc.status]?.icon && (() => {
                    const Icon = statusConfig[selectedDoc.status].icon;
                    return <Icon className="w-3 h-3" />;
                  })())}
                  {statusConfig[selectedDoc.status]?.label || selectedDoc.status}
                </span>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Country</p>
                <p className="font-semibold text-[var(--ink-950)]">{selectedDoc.country || "—"}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Document Number</p>
                <p className="font-semibold text-[var(--ink-950)] font-mono">{selectedDoc.document_number || "—"}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Submitted</p>
                <p className="font-semibold text-[var(--ink-950)]">{format(new Date(selectedDoc.created_at), "MMM dd, yyyy HH:mm")}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Expires</p>
                <p className="font-semibold text-[var(--ink-950)]">{selectedDoc.expires_at ? format(new Date(selectedDoc.expires_at), "MMM dd, yyyy") : "—"}</p>
              </div>
            </div>

            {/* Documents: signed links from the private bucket, valid for one hour */}
            {selectedCleanupPending && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
                <p>Hosted file removal is pending for this approved request.</p>
                <button
                  type="button"
                  onClick={() => void removeHostedFiles(selectedDoc.id)}
                  disabled={loading !== null}
                  className="rounded-full border border-amber-200 px-3 py-1.5 font-semibold hover:bg-amber-100 disabled:opacity-50"
                >
                  {loading === selectedDoc.id ? "Removing files…" : "Retry file removal"}
                </button>
              </div>
            )}
            {selectedDoc.storage_cleanup_completed_at ? (
              <p className="rounded-xl bg-[var(--paper-2)] p-4 text-sm text-[var(--ink-600)]">Hosted files were removed after archive confirmation. View the archived copies in your company’s KYC archive.</p>
            ) : (selectedDoc.front_image_url || selectedDoc.back_image_url || selectedDoc.selfie_image_url) ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {([
                  ["Front", selectedDoc.front_image_url],
                  ["Back", selectedDoc.back_image_url],
                  ["Selfie", selectedDoc.selfie_image_url],
                ] as const).map(([label, url]) =>
                  url ? (
                    <a key={label} href={url} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--paper-2)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt={`${label} of document`} className="h-40 w-full object-cover transition-transform group-hover:scale-[1.02]" />
                      <span className="block px-3 py-2 text-xs font-semibold text-[var(--ink-700)]">{label} · open full size</span>
                    </a>
                  ) : null,
                )}
              </div>
            ) : !selectedCleanupPending && (
              <p className="rounded-xl bg-[var(--paper-2)] p-4 text-sm text-[var(--ink-500)]">This submission has no document images. Ask the trader to submit again from Settings.</p>
            )}

            {canRemoveExistingFiles && (
              <div className="border-t border-[var(--border)] pt-4">
                {existingArchiveConfirmed === null ? (
                  <button
                    type="button"
                    onClick={() => setExistingArchiveConfirmed(false)}
                    disabled={loading !== null}
                    className="rounded-full border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Remove hosted files
                  </button>
                ) : (
                  <div>
                    <ArchiveConfirmation alreadyApproved checked={existingArchiveConfirmed} disabled={loading !== null} onChange={setExistingArchiveConfirmed} />
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExistingArchiveConfirmed(null)}
                        disabled={loading !== null}
                        className="rounded-full px-4 py-2 text-sm font-semibold hover:bg-[var(--paper-2)] disabled:opacity-50"
                      >
                        Cancel removal
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeHostedFiles(selectedDoc.id, true)}
                        disabled={!existingArchiveConfirmed || loading !== null}
                        className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {loading === selectedDoc.id ? "Removing files…" : "Permanently remove files"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Admin Notes */}
            {selectedDoc.admin_notes && (
              <div className="p-4 bg-[var(--paper-2)] rounded-xl">
                <p className="text-xs text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Admin Notes</p>
                <p className="text-sm text-[var(--ink-700)]">{selectedDoc.admin_notes}</p>
              </div>
            )}

            {/* Rejection Reason */}
            {selectedDoc.rejection_reason && (
              <div className="p-4 bg-red-50 rounded-xl border border-red-100">
                <p className="text-xs text-red-600 uppercase tracking-wider font-medium mb-1">Rejection Reason</p>
                <p className="text-sm text-red-700">{selectedDoc.rejection_reason}</p>
              </div>
            )}

            {/* Actions */}
            {(selectedDoc.status === "pending" || selectedDoc.status === "reupload_requested") && (
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => { setIsViewModalOpen(false); openActionModal(selectedDoc, "approve"); }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white font-semibold rounded-xl hover:bg-emerald-700 transition-colors"
                >
                  <Check className="w-4 h-4" /> Approve
                </button>
                <button
                  onClick={() => { setIsViewModalOpen(false); openActionModal(selectedDoc, "reject"); }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-colors"
                >
                  <X className="w-4 h-4" /> Reject
                </button>
                <button
                  onClick={() => { setIsViewModalOpen(false); openActionModal(selectedDoc, "reupload"); }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-sky-600 text-white font-semibold rounded-xl hover:bg-sky-700 transition-colors"
                >
                  <Upload className="w-4 h-4" /> Re-upload
                </button>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      {/* Action Modal */}
      <AdminModal
        isOpen={isActionModalOpen}
        onClose={() => { setIsActionModalOpen(false); setRejectionReason(""); setAdminNotes(""); }}
        title={
          actionType === "approve" ? "Approve Document" :
          actionType === "reject" ? "Reject Document" :
          "Request Re-upload"
        }
        description={selectedDoc ? `${docTypeLabels[selectedDoc.document_type]} for ${selectedDoc.profiles?.display_name}` : ""}
      >
        {selectedDoc && (
          <div className="space-y-4">
            {actionType === "reject" && (
              <div>
                <label className="block text-sm font-semibold text-[var(--ink-950)] mb-1">Rejection Reason</label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full border border-[var(--border)] rounded-xl p-3 text-sm outline-none focus:border-[var(--ink-950)] transition-colors"
                  rows={3}
                  placeholder="Explain why this document was rejected..."
                  required
                />
              </div>
            )}
            <div>
              <label className="block text-sm font-semibold text-[var(--ink-950)] mb-1">Admin Notes (Internal)</label>
              <textarea
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                className="w-full border border-[var(--border)] rounded-xl p-3 text-sm outline-none focus:border-[var(--ink-950)] transition-colors"
                rows={2}
                placeholder="Add internal notes (not visible to user)..."
              />
            </div>
            {canArchiveSingle && (
              <ArchiveConfirmation checked={archiveConfirmed} disabled={loading === selectedDoc.id} onChange={setArchiveConfirmed} />
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => { setIsActionModalOpen(false); setRejectionReason(""); setAdminNotes(""); }}
                className="px-4 py-2 font-semibold text-[var(--ink-600)] hover:bg-[var(--border)] rounded-full transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAction}
                disabled={loading === selectedDoc.id || (actionType === "reject" && !rejectionReason)}
                className={`px-4 py-2 font-bold text-white rounded-full transition-colors disabled:opacity-50 ${
                  actionType === "approve" ? "bg-emerald-600 hover:bg-emerald-700" :
                  actionType === "reject" ? "bg-red-600 hover:bg-red-700" :
                  "bg-sky-600 hover:bg-sky-700"
                }`}
              >
                {loading === selectedDoc.id ? "Processing..." : "Confirm"}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
