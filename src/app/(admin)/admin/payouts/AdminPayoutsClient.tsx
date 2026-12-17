"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { useAdminRole } from "@/lib/admin-context";
import { canView } from "../customers/model";
import { AdminTable } from "@/components/admin/AdminTable";
import { AdminModal } from "@/components/admin/AdminModal";
import { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { Clock, StickyNote, CircleCheck as CheckCircle, Circle as XCircle, DollarSign, Wallet, Eye, TriangleAlert as AlertTriangle, Search, Building2, Banknote } from "lucide-react";
import { toast } from "sonner";

interface Payout {
  id: string;
  user_id: string;
  account_id: string;
  amount: number;
  crypto_address: string;
  status: string;
  created_at: string;
  profit: number;
  profit_split: number;
  sequence_no?: number | null;
  on_demand?: boolean | null;
  trader_share?: number | null;
  stipend_amount?: number | null;
  fee_refund_amount?: number | null;
  kyc_status?: string | null;
  notes: string | null;
  payment_method: string;
  payment_details: string | null;
  processed_at: string | null;
  processed_by: string | null;
  profiles: { id: string; email: string; display_name: string } | null;
  accounts: { id: string; label: string; balance: number; equity: number; starting_balance: number } | null;
}

interface AdminPayoutsClientProps {
  initialPayouts: Payout[];
}

const statusConfig: Record<string, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-amber-50 text-amber-700 border-amber-200" },
  paid: { label: "Paid", className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  rejected: { label: "Rejected", className: "bg-red-50 text-red-700 border-red-200" },
};

export function AdminPayoutsClient({ initialPayouts }: AdminPayoutsClientProps) {
  const router = useRouter();
  const [payouts, setPayouts] = useState<Payout[]>(initialPayouts);
  const [statusFilter, setStatusFilter] = useState(initialPayouts.some(p => p.status === "pending") ? "pending" : "all");
  const [ledger, setLedger] = useState(false);
  const { role } = useAdminRole();
  const [searchQuery, setSearchQuery] = useState("");
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  const [selectedPayout, setSelectedPayout] = useState<Payout | null>(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isActionModalOpen, setIsActionModalOpen] = useState(false);
  const [actionType, setActionType] = useState<"approve" | "reject" | null>(null);
  const [adminNotes, setAdminNotes] = useState("");

  const filteredPayouts = useMemo(() => {
    return payouts.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (searchQuery) {
        const s = searchQuery.toLowerCase();
        const name = (p.profiles?.display_name || "").toLowerCase();
        const email = (p.profiles?.email || "").toLowerCase();
        const addr = (p.crypto_address || "").toLowerCase();
        const details = (p.payment_details || "").toLowerCase();
        return p.accounts?.label?.toLowerCase().includes(s) || p.account_id?.toLowerCase().includes(s) || name.includes(s) || email.includes(s) || addr.includes(s) || details.includes(s);
      }
      return true;
    });
  }, [payouts, statusFilter, searchQuery]);

  const highlighted = filteredPayouts.find(payout => payout.id === reviewId) ?? filteredPayouts[0];
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format;
  const accountMoney = (value?: number | null) => value != null && Number.isFinite(Number(value)) ? money(Number(value)) : "—";
  const destination = (highlighted?.payment_details || highlighted?.crypto_address || "").trim();
  const person = (p: Payout, detail = false) => {
    const name = p.profiles?.display_name || p.profiles?.email || "Trader";
    return (
      <span className="ops-person">
        <span className="ops-avatar">{name[0]?.toUpperCase()}</span>
        <span className="min-w-0">
          <strong className="block truncate" title={name}>{name}</strong>
          <small className="block truncate">{detail ? p.profiles?.email :
            [p.accounts?.label || p.account_id?.slice(0, 8), format(new Date(p.created_at), "MMM d, yyyy"), statusFilter === "all" && p.status].filter(Boolean).join(" · ")}</small>
        </span>
      </span>
    );
  };

  const handleAction = async () => {
    if (!selectedPayout || !actionType) return;

    const status = actionType === "approve" ? "paid" : "rejected";
    setLoading(selectedPayout.id);
    try {
      const res = await fetch("/api/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId: selectedPayout.id, status, notes: adminNotes || undefined }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update");

      if (data.warning) {
        // The profit could not go back (e.g. the account is frozen or breached); the trader's notice doesn't claim it did.
        toast.warning(`Payout rejected. ${data.warning} The trader's notice doesn't say it went back.`, { duration: 15000 });
      } else {
        toast.success(`Payout ${status === "paid" ? "approved and marked as paid" : "rejected"}`);
      }
      setPayouts((prev) =>
        prev.map((p) =>
          p.id === selectedPayout.id
            ? { ...p, status, notes: adminNotes || p.notes, processed_at: new Date().toISOString() }
            : p
        )
      );
      setIsActionModalOpen(false);
      setAdminNotes("");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(null);
    }
  };

  const openViewModal = (payout: Payout) => {
    setReviewId(payout.id);
    setSelectedPayout(payout);
    setIsViewModalOpen(true);
  };

  const openActionModal = (payout: Payout, action: "approve" | "reject") => {
    setSelectedPayout(payout);
    setActionType(action);
    setAdminNotes(payout.notes || "");
    setIsActionModalOpen(true);
  };

  const columns: ColumnDef<Payout>[] = [
    {
      accessorKey: "profiles",
      header: "Trader",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[var(--ink-950)]">{row.original.profiles?.display_name || "—"}</p>
          <p className="text-xs text-[var(--ink-400)]">{row.original.profiles?.email}</p>
        </div>
      ),
    },
    {
      accessorKey: "accounts",
      header: "Account",
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs text-[var(--ink-600)]">{row.original.accounts?.label || row.original.account_id?.substring(0, 8)}</p>
          <p className="text-xs text-[var(--ink-400)]">{accountMoney(row.original.accounts?.balance)}</p>
        </div>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <DollarSign className="w-3.5 h-3.5 text-[var(--ink-400)]" />
          <span className="font-semibold text-[var(--ink-950)]">{Number(row.original.amount).toLocaleString()}</span>
        </div>
      ),
    },
    {
      accessorKey: "profit",
      header: "Profit / Split",
      cell: ({ row }) => (
        <div className="text-xs">
          <p className="text-[var(--ink-600)]">${Number(row.original.profit).toLocaleString()} profit</p>
          <p className="text-[var(--ink-400)]">{row.original.profit_split}% split</p>
        </div>
      ),
    },
    {
      accessorKey: "payment_method",
      header: "Payment",
      cell: ({ row }) => {
        const p = row.original;
        const method = p.payment_method || "crypto";
        const display = p.payment_details || p.crypto_address || "—";
        const Icon = method === "bank" ? Building2 : method === "wise" ? Banknote : Wallet;
        const methodLabel = method === "bank" ? "Bank" : method === "wise" ? "Wise" : "Crypto";
        return (
          <div>
            <div className="flex items-center gap-1 mb-0.5">
              <Icon className="w-3 h-3 text-[var(--ink-400)]" />
              <span className="text-[10px] font-medium text-[var(--ink-500)] uppercase tracking-wider">{methodLabel}</span>
            </div>
            <span className="font-mono text-xs truncate max-w-[130px] block" title={display}>
              {display}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const config = statusConfig[row.original.status] || statusConfig.pending;
        return (
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${config.className}`}>
            {row.original.status === "pending" && <Clock className="w-3 h-3" />}
            {row.original.status === "paid" && <CheckCircle className="w-3 h-3" />}
            {row.original.status === "rejected" && <XCircle className="w-3 h-3" />}
            {config.label}
          </span>
        );
      },
    },
    {
      accessorKey: "created_at",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-sm text-[var(--ink-500)] whitespace-nowrap">
          {format(new Date(row.original.created_at), "MMM dd, yyyy")}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex items-center gap-1">
            <button
              onClick={() => openViewModal(p)}
              className="p-1.5 text-[var(--ink-400)] hover:text-[var(--ink-950)] hover:bg-[var(--border)] rounded-lg transition-colors"
              title="View Details"
            >
              <Eye className="w-4 h-4" />
            </button>
            {p.status === "pending" && (
              <>
                <button
                  onClick={() => openActionModal(p, "approve")}
                  disabled={loading === p.id}
                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50"
                  title="Approve & Pay"
                >
                  <CheckCircle className="w-4 h-4" />
                </button>
                <button
                  onClick={() => openActionModal(p, "reject")}
                  disabled={loading === p.id}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                  title="Reject"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </>
            )}
            {p.notes && (
              <span className="p-1.5 text-amber-500" title="Has notes">
                <StickyNote className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className={ledger ? "space-y-4" : "admin-payout-layout"}>
      <div className="min-w-0 space-y-4">
        <section className="ops-panel ops-night">
          <div className="min-w-0">
            <span>{statusConfig[statusFilter]?.label || "All"} {statusFilter === "all" ? "requests" : "payouts"}</span>
            <h2>{money(filteredPayouts.reduce((sum, p) => sum + Number(p.amount), 0))}</h2>
            <small>{filteredPayouts.length} {filteredPayouts.length === 1 ? "request" : "requests"} · USD{searchQuery && " · Filtered"}</small>
          </div>
          <Wallet size={35} className="shrink-0" />
        </section>
        <section className="ops-panel ops-queue">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="ops-tabs">
              {["pending", "paid", "rejected", "all"].map(key => (
                <button type="button" key={key} aria-pressed={statusFilter === key}
                  onClick={() => { setReviewId(null); setStatusFilter(key); }}>
                  {statusConfig[key]?.label || "All"}
                </button>
              ))}
            </div>
            <button type="button" className="text-xs font-semibold underline underline-offset-4" onClick={() => setLedger(!ledger)}>
              {ledger ? "Review view" : "Full table"}
            </button>
          </div>
          <label className="ops-search">
            <Search size={16} />
            <input type="search" aria-label="Search payouts" placeholder="Trader, account or payment details" value={searchQuery}
              onChange={e => { setSearchQuery(e.target.value); setReviewId(null); }} />
          </label>
          {ledger ? (
            <div data-lenis-prevent="" className="overflow-x-auto"><AdminTable data={filteredPayouts} columns={columns} searchable={false} /></div>
          ) : (
            <div key={statusFilter + ":" + searchQuery} className="ops-payout-list" data-lenis-prevent="">
              {filteredPayouts.map(p => (
                <button type="button" key={p.id} aria-pressed={p.id === highlighted?.id}
                  onClick={() => {
                    setReviewId(p.id);
                    if (window.matchMedia("(max-width: 759px)").matches) openViewModal(p);
                  }}>
                  {person(p)}
                  <b>{money(Number(p.amount))}</b>
                </button>
              ))}
              {!filteredPayouts.length && <p className="py-8 text-center text-sm">No payout requests match these filters.</p>}
            </div>
          )}
        </section>
      </div>
      {!ledger && highlighted && (
        <aside className="ops-panel ops-breakdown">
          <header>
            <h2 className="text-base font-semibold">Payout breakdown</h2>
            <span className={`rounded-full border px-2 py-1 text-xs ${statusConfig[highlighted.status]?.className || ""}`}>
              {statusConfig[highlighted.status]?.label || highlighted.status}
            </span>
          </header>
          {person(highlighted, true)}
          <section className="ops-receipt">
            <small>{highlighted.status === "rejected" ? "Requested amount" : "Net payout"}</small>
            <h3>{money(Number(highlighted.amount))}</h3>
            <dl>
              <div><dt>Gross profit</dt><dd>{money(Number(highlighted.profit))}</dd></div>
              <div><dt>Trader split</dt><dd>{highlighted.profit_split}%</dd></div>
              <div><dt>Stipend</dt><dd>{money(Number(highlighted.stipend_amount ?? 0))}</dd></div>
              <div><dt>Fee refund</dt><dd>{money(Number(highlighted.fee_refund_amount ?? 0))}</dd></div>
              <div><dt>Transfer</dt><dd className="capitalize">{highlighted.payment_method || "Crypto"}</dd></div>
              <div><dt>Destination</dt><dd>{destination.length > 4 ? "•••• " + destination.slice(-4) : "—"}</dd></div>
            </dl>
          </section>
          <button type="button" className="ops-primary w-full" onClick={() => openViewModal(highlighted)}>Review request →</button>
          {canView(role) && highlighted.user_id && <Link className="block text-center text-sm font-medium" href={`/admin/customers/${highlighted.user_id}`}>Customer 360 ↗</Link>}
        </aside>
      )}

      {/* View Modal */}
      <AdminModal
        isOpen={isViewModalOpen}
        onClose={() => setIsViewModalOpen(false)}
        title="Payout Details"
        size="lg"
      >
        {selectedPayout && (
          <div className="space-y-5 [overflow-wrap:anywhere]">
            {/* User */}
            <div className="flex items-start gap-4 p-4 bg-[var(--paper-2)] rounded-xl">
              <div className="w-10 h-10 rounded-full bg-[var(--ink-950)] flex items-center justify-center text-white font-bold">
                {(selectedPayout.profiles?.display_name || "?").charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-semibold text-[var(--ink-950)]">{selectedPayout.profiles?.display_name || "Unknown"}</p>
                <p className="text-sm text-[var(--ink-500)]">{selectedPayout.profiles?.email}</p>
              </div>
            </div>

            {/* Details Grid */}
            <div className="grid grid-cols-2 gap-2 sm:gap-4">
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Amount</p>
                <p className="font-semibold text-[var(--ink-950)] text-lg">{money(Number(selectedPayout.amount))}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Status</p>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border ${
                  statusConfig[selectedPayout.status]?.className || statusConfig.pending.className
                }`}>
                  {statusConfig[selectedPayout.status]?.label}
                </span>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Profit</p>
                <p className="font-semibold text-[var(--ink-950)]">{money(Number(selectedPayout.profit))}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Profit Split</p>
                <p className="font-semibold text-[var(--ink-950)]">{selectedPayout.profit_split}%</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Payout number</p>
                <p className="font-semibold text-[var(--ink-950)]">
                  {selectedPayout.sequence_no ? `#${selectedPayout.sequence_no}` : "—"} {selectedPayout.on_demand ? "· on demand" : ""}
                </p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Identity check</p>
                <p className={`font-semibold capitalize ${selectedPayout.kyc_status === "approved" ? "text-emerald-700" : "text-amber-700"}`}>{selectedPayout.kyc_status || "pending"}</p>
              </div>
              {(Number(selectedPayout.stipend_amount) > 0 || Number(selectedPayout.fee_refund_amount) > 0 || selectedPayout.trader_share != null) && (
                <div className="p-3 bg-[var(--paper-2)] rounded-xl col-span-2">
                  <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">What the amount is made of</p>
                  <p className="text-sm text-[var(--ink-700)]">
                    Profit share ${Number(selectedPayout.trader_share ?? 0).toLocaleString()}
                    {Number(selectedPayout.stipend_amount) > 0 ? ` + stipends $${Number(selectedPayout.stipend_amount).toLocaleString()}` : ""}
                    {Number(selectedPayout.fee_refund_amount) > 0 ? ` + fee refund $${Number(selectedPayout.fee_refund_amount).toLocaleString()}` : ""}
                  </p>
                </div>
              )}
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Payment Method</p>
                <p className="font-semibold text-[var(--ink-950)] capitalize">{selectedPayout.payment_method || "crypto"}</p>
              </div>
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Crypto Address</p>
                <p className="font-mono text-xs text-[var(--ink-700)] break-all">{selectedPayout.crypto_address || "—"}</p>
              </div>
              {selectedPayout.payment_details && (
                <div className="p-3 bg-[var(--paper-2)] rounded-xl col-span-2">
                  <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Payment Details</p>
                  <p className="text-sm text-[var(--ink-700)] break-all whitespace-pre-wrap">{selectedPayout.payment_details}</p>
                </div>
              )}
              <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Requested</p>
                <p className="font-semibold text-[var(--ink-950)]">{format(new Date(selectedPayout.created_at), "MMM dd, yyyy HH:mm")}</p>
              </div>
              {selectedPayout.processed_at && (
                <div className="p-3 bg-[var(--paper-2)] rounded-xl">
                  <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-1">Processed</p>
                  <p className="font-semibold text-[var(--ink-950)]">{format(new Date(selectedPayout.processed_at), "MMM dd, yyyy HH:mm")}</p>
                </div>
              )}
            </div>

            {/* Account Info */}
            {selectedPayout.accounts && (
              <div className="p-4 bg-[var(--paper-2)] rounded-xl">
                <p className="text-[10px] text-[var(--ink-400)] uppercase tracking-wider font-medium mb-2">Trading Account</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-[var(--ink-500)]">Label</p>
                    <p className="font-semibold text-sm">{selectedPayout.accounts.label}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--ink-500)]">Balance</p>
                    <p className="font-semibold text-sm">{accountMoney(selectedPayout.accounts.balance)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-[var(--ink-500)]">Equity</p>
                    <p className="font-semibold text-sm">{accountMoney(selectedPayout.accounts.equity)}</p>
                  </div>
                </div>
              </div>
            )}

            {/* Notes */}
            {selectedPayout.notes && (
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-100">
                <p className="text-[10px] text-amber-600 uppercase tracking-wider font-medium mb-1">Admin Notes</p>
                <p className="text-sm text-amber-800">{selectedPayout.notes}</p>
              </div>
            )}

            {/* Actions */}
            {selectedPayout.status === "pending" && (
              <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                <button
                  onClick={() => { setIsViewModalOpen(false); openActionModal(selectedPayout, "approve"); }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white font-semibold rounded-xl hover:bg-emerald-700 transition-colors"
                >
                  <CheckCircle className="w-4 h-4" /> Approve & Pay
                </button>
                <button
                  onClick={() => { setIsViewModalOpen(false); openActionModal(selectedPayout, "reject"); }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-colors"
                >
                  <XCircle className="w-4 h-4" /> Reject
                </button>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      {/* Action Modal */}
      <AdminModal
        isOpen={isActionModalOpen}
        onClose={() => { setIsActionModalOpen(false); setAdminNotes(""); }}
        title={actionType === "approve" ? "Approve Payout" : "Reject Payout"}
        description={selectedPayout ? `${money(Number(selectedPayout.amount))} via ${selectedPayout.payment_method || "crypto"}${selectedPayout.payment_details ? " — " + selectedPayout.payment_details.substring(0, 30) + "..." : selectedPayout.crypto_address ? " — " + selectedPayout.crypto_address.substring(0, 20) + "..." : ""}` : ""}
      >
        {selectedPayout && (
          <div className="space-y-4">
            {actionType === "approve" ? (
              <div className="flex items-start gap-3 p-4 bg-emerald-50 rounded-xl border border-emerald-100">
                <CheckCircle className="w-5 h-5 text-emerald-600 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-emerald-800">Confirm Approval</p>
                  <p className="text-sm text-emerald-700 mt-1">This will mark the payout as paid. Ensure the crypto transfer has been completed before confirming.</p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 p-4 bg-red-50 rounded-xl border border-red-100">
                <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-red-800">Confirm Rejection</p>
                  <p className="text-sm text-red-700 mt-1">This will reject the payout and return the profit to the trader&apos;s account balance. If that account is no longer active or funded, nothing goes back.</p>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-[var(--ink-950)] mb-1">Admin Notes</label>
              <textarea
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                className="w-full border border-[var(--border)] rounded-xl p-3 text-sm outline-none focus:border-[var(--ink-950)] transition-colors"
                rows={3}
                placeholder="Add internal notes (optional)..."
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => { setIsActionModalOpen(false); setAdminNotes(""); }}
                className="px-4 py-2 font-semibold text-[var(--ink-600)] hover:bg-[var(--border)] rounded-full transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAction}
                disabled={loading === selectedPayout.id}
                className={`px-4 py-2 font-bold text-white rounded-full transition-colors disabled:opacity-50 ${
                  actionType === "approve" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {loading === selectedPayout.id ? "Processing..." : "Confirm"}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
