"use client";

import { useState, useEffect } from "react";
import { Plus, Search, ArrowUpRight, Wallet, LayoutGrid, List } from "lucide-react";
import { AdminTable } from "@/components/admin/AdminTable";
import { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import Link from "@/components/IntentLink";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { CreateAccountModal } from "@/components/admin/trading/CreateAccountModal";
import { LeverageModal } from "@/components/admin/trading/LeverageModal";
import { AssignChallengeModal } from "@/components/admin/trading/AssignChallengeModal";
import {
  AccountActionsMenu,
} from "@/components/admin/trading/AccountActionsMenu";
import {
  fetchTradingAccounts,
  createTradingAccount,
  accountAction,
  deleteTradingAccount,
} from "@/lib/trading-client";

type DialogKind = "reset" | "disable" | "enable" | "pass" | "breach" | "delete" | null;

const phases: Record<string, string> = { all: "All", challenge: "Phase 1", verification: "Phase 2", phase_3: "Phase 3", funded: "Funded" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const pageSize = 12;

export default function TradingAccountsPage() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // links from other admin pages can open the list filtered: /admin/trading/accounts?search=<email>
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [statusFilter, setStatusFilter] = useState("all");

  const [phase, setPhase] = useState("all");
  const [table, setTable] = useState(false);
  const [page, setPage] = useState(1);

  // Modal / dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [leverageTarget, setLeverageTarget] = useState<any>(null);
  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [confirmKind, setConfirmKind] = useState<DialogKind>(null);
  const [confirmTarget, setConfirmTarget] = useState<any>(null);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    loadAccounts();
  }, []);

  async function loadAccounts() {
    setLoading(true);
    try {
      const { accounts } = await fetchTradingAccounts();
      setAccounts(accounts);
    } catch (e: any) {
      toast.error(e.message || "Failed to load accounts");
    } finally {
      setLoading(false);
    }
  }

  // Replace a single account row in local state (instant update, no refresh).
  function upsertAccount(updated: any) {
    setAccounts((prev) =>
      prev.some((a) => a.id === updated.id)
        ? prev.map((a) => (a.id === updated.id ? updated : a))
        : [updated, ...prev]
    );
  }

  function removeAccount(id: string) {
    setAccounts((prev) => prev.filter((a) => a.id !== id));
  }

  // ---- Action handlers -----------------------------------------------------
  async function handleCreate(payload: any) {
    setActionLoading(true);
    try {
      const { account } = await createTradingAccount(payload);
      // Re-fetch to hydrate joined fields (profiles / platform / rule names).
      await loadAccounts();
      toast.success(`Account ${account.account_number} issued`);
      setCreateOpen(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to create account");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleLeverage(leverage: number) {
    if (!leverageTarget) return;
    setActionLoading(true);
    try {
      const { account } = await accountAction(leverageTarget.id, {
        action: "change_leverage",
        leverage,
      });
      upsertAccount(account);
      toast.success(`Leverage updated to 1:${leverage}`);
      setLeverageTarget(null);
    } catch (e: any) {
      toast.error(e.message || "Failed to update leverage");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleAssign(ruleId: string, phase: string) {
    if (!assignTarget) return;
    setActionLoading(true);
    try {
      const { account } = await accountAction(assignTarget.id, {
        action: "assign_challenge",
        rule_id: ruleId,
        phase,
      });
      upsertAccount(account);
      toast.success("Challenge assigned");
      setAssignTarget(null);
    } catch (e: any) {
      toast.error(e.message || "Failed to assign challenge");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleConfirm() {
    if (!confirmKind || !confirmTarget) return;
    setActionLoading(true);
    try {
      if (confirmKind === "delete") {
        await deleteTradingAccount(confirmTarget.id);
        removeAccount(confirmTarget.id);
        toast.success("Account deleted");
      } else {
        const payload: Record<string, { action: string; status?: string }> = {
          reset: { action: "reset_challenge" },
          disable: { action: "disable" },
          enable: { action: "enable" },
          pass: { action: "change_status", status: "passed" },
          breach: { action: "change_status", status: "breached" },
        };
        const { account } = await accountAction(confirmTarget.id, payload[confirmKind]);
        if (confirmKind === "reset" || confirmKind === "pass") await loadAccounts();
        else upsertAccount(account);
        const msg: Record<string, string> = {
          reset: "Account reset",
          disable: "Trading suspended",
          enable: "Trading re-enabled",
          pass: "Phase passed. The next account has been issued.",
          breach: "Account closed as breached",
        };
        toast.success(msg[confirmKind]);
      }
      setConfirmKind(null);
      setConfirmTarget(null);
    } catch (e: any) {
      toast.error(e.message || "Action failed");
    } finally {
      setActionLoading(false);
    }
  }

  function openConfirm(kind: DialogKind, account: any) {
    setConfirmTarget(account);
    setConfirmKind(kind);
  }

  // ---- Filtering -----------------------------------------------------------
  const filteredAccounts = accounts.filter((acc) => {
    const matchesSearch =
      !search || String(acc.account_number ?? "").toLowerCase().includes(search.toLowerCase()) ||
      acc.profiles?.email?.toLowerCase().includes(search.toLowerCase()) ||
      acc.profiles?.display_name?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "all" || acc.status === statusFilter;
    return matchesSearch && matchesStatus && (phase === 'all' || phase === acc.phase);
  });

  const confirmConfig: Record<
    Exclude<DialogKind, null>,
    { title: string; message: string; confirmLabel: string; destructive: boolean }
  > = {
    reset: {
      title: "Reset account",
      message:
        "The trader gets a fresh account at the same phase, size and rules. Open positions on this one are closed at market and it stops trading. Continue?",
      confirmLabel: "Reset account",
      destructive: false,
    },
    disable: {
      title: "Suspend trading",
      message:
        "Open positions are closed at the current price, pending orders are cancelled and the trader cannot trade until you re-enable the account. Continue?",
      confirmLabel: "Suspend",
      destructive: false,
    },
    enable: {
      title: "Re-enable trading",
      message: "Let the trader trade on this account again?",
      confirmLabel: "Re-enable",
      destructive: false,
    },
    pass: {
      title: "Mark phase passed",
      message:
        "Open positions are closed at market, this phase is marked passed and the next account is issued (for Access, the trader is asked to pay the fee). Continue?",
      confirmLabel: "Mark passed",
      destructive: false,
    },
    breach: {
      title: "Close as breached",
      message:
        "Use this for a rule violation. Open positions are closed at market and the account is closed. No free reset is offered. Continue?",
      confirmLabel: "Close account",
      destructive: true,
    },
    delete: {
      title: "Delete account",
      message:
        "Trading stops and the account is hidden from the trader. Its trades, payouts and audit history are kept. Continue?",
      confirmLabel: "Delete account",
      destructive: true,
    },
  };

  const pages = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const current = Math.min(page, pages);
  const actions = (account: (typeof accounts)[number]) => (
    <AccountActionsMenu
      account={account}
      handlers={{
        onResetChallenge: () => openConfirm("reset", account),
        onAssignChallenge: () => setAssignTarget(account),
        onEnable: () => openConfirm("enable", account),
        onDisable: () => openConfirm("disable", account),
        onPass: () => openConfirm("pass", account),
        onBreach: () => openConfirm("breach", account),
        onChangeLeverage: () => setLeverageTarget(account),
        onDelete: () => openConfirm("delete", account),
      }}
    />
  );

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "account_number",
      header: "Account",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-blue-50 flex items-center justify-center border border-blue-100">
            <Wallet className="w-4 h-4 text-blue-600" />
          </div>
          <div>
            <Link href={`/admin/trading/accounts/${row.original.id}`} className="font-bold text-[14px] text-[var(--ink-950)] hover:text-blue-600 hover:underline">
              {row.original.account_number}
            </Link>
            <p className="text-[11px] text-[var(--ink-500)] mt-0.5">{row.original.tpp_platforms?.name || 'Unknown Platform'}</p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "user",
      header: "Customer",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-[13px] text-[var(--ink-950)]">{row.original.profiles?.display_name || "\u2014"}</p>
          <p className="text-[11px] text-[var(--ink-500)]">{row.original.profiles?.email || "\u2014"}</p>
        </div>
      ),
    },
    {
      accessorKey: "balance",
      header: "Balance / Equity",
      cell: ({ row }) => {
        const bal = parseFloat(row.original.balance) || 0;
        const eq = parseFloat(row.original.equity) || 0;
        const isUp = eq >= bal;
        return (
          <div>
            <p className="font-bold text-[13px]">${bal.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</p>
            <p className={cn("text-[11px] font-medium", isUp ? "text-emerald-600" : "text-red-600")}>
              ${eq.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}
            </p>
          </div>
        )
      },
    },
    {
      accessorKey: "phase",
      header: "Phase",
      cell: ({ row }) => (
        <span className="capitalize text-[13px] font-semibold text-[var(--ink-700)]">
          {String(row.original.phase || "").replace("_", " ")}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = row.original.status;
        return (
          <span className={cn(
            "inline-flex px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
            s === "active" ? "bg-emerald-50 text-emerald-700" :
            s === "breached" ? "bg-red-50 text-red-700" :
            s === "passed" ? "bg-blue-50 text-blue-700" :
            s === "suspended" ? "bg-amber-50 text-amber-700" :
            s === "funded" ? "bg-lime-100 text-lime-800" :
            s === "deleted" ? "bg-gray-200 text-gray-500" :
            "bg-gray-100 text-gray-700"
          )}>
            {s}
          </span>
        )
      },
    },
    {
      accessorKey: "created_at",
      header: "Created",
      cell: ({ row }) => <span className="text-[13px]">{format(new Date(row.original.created_at), "MMM dd, yyyy")}</span>,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        actions(row.original)
      ),
    },
  ];

  return (
    <div className="admin-accounts space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-bold">Trading accounts</h1>
        <button className="ops-primary" onClick={() => setCreateOpen(true)}>
          <Plus size={17} /> Issue account
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="ops-search">
          <Search size={17} />
          <input type="search" placeholder="Account number or trader" aria-label="Search by account number, email or name"
            value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        </label>
        <select className="ops-status" aria-label="Filter by account status" value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="breached">Breached</option>
            <option value="passed">Passed</option>
            <option value="suspended">Suspended</option>
            <option value="funded">Funded</option>
            <option value="deleted">Deleted</option>
        </select>
        <div className="ops-tabs ml-auto">
          <button aria-label="Card view" title="Card view" aria-pressed={!table} onClick={() => setTable(false)}><LayoutGrid size={16} /></button>
          <button aria-label="Table view" title="Table view" aria-pressed={table} onClick={() => setTable(true)}><List size={16} /></button>
        </div>
      </div>
      <div className="ops-tabs">
        {Object.entries(phases).map(([key, label]) => (
          <button key={key} aria-pressed={phase === key} onClick={() => { setPhase(key); setPage(1); }}>{label}</button>
        ))}
      </div>
      {table ? <AdminTable data={filteredAccounts} columns={columns} loading={loading} searchable={false} />
        : loading || !filteredAccounts.length ? (
          <p role="status" className="ops-panel text-center text-sm">{loading ? "Loading accounts…" : "No accounts match your filters."}</p>
        ) : (
          <>
            <div className="ops-grid">
              {filteredAccounts.slice((current - 1) * pageSize, current * pageSize).map(acc => {
                const trader = acc.profiles?.display_name || acc.profiles?.email || "Trader";
                const equity = Number(acc.equity);
                const start = Number(acc.starting_balance);
                const hasEquity = acc.equity != null && Number.isFinite(equity);
                const delta = hasEquity && start > 0 ? Math.round((equity - start) * 100) / 100 : null;
                return (
                  <article key={acc.id} className="ops-panel ops-account">
                    <header>
                      <Link href={`/admin/trading/accounts/${acc.id}`} className="truncate font-semibold">
                        {acc.account_number || acc.id.slice(0, 8)}
                      </Link>
                      <span className="ops-phase">{phases[acc.phase] || acc.phase}</span>
                      {actions(acc)}
                    </header>
                    <div className="ops-equity"><span className="sr-only">Equity </span>{hasEquity ? usd.format(equity) : "—"}</div>
                    <div className="ops-change">
                      <small>{start > 0 ? usd.format(start).replace(".00", "") : "—"} · {acc.trading_rules?.name || "Custom"}</small>
                      {delta !== null && <b title="Equity change since start" className={delta < 0 ? "ops-loss" : "ops-gain"}>
                        {delta > 0 ? "+" : ""}{usd.format(delta)}
                      </b>}
                    </div>
                    <footer>
                      <span className="ops-avatar">{trader[0]?.toUpperCase()}</span>
                      <div className="min-w-0 flex-1">
                        <strong className="block truncate" title={acc.profiles?.email}>{trader}</strong>
                        <small className="block truncate capitalize">{acc.tpp_platforms?.name || "Trading account"} · {acc.status}</small>
                      </div>
                      <ArrowUpRight size={18} />
                    </footer>
                  </article>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 text-sm">
              <button className="ops-status" disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</button>
              {current} / {pages} · {filteredAccounts.length} accounts
              <button className="ops-status" disabled={current >= pages} onClick={() => setPage(current + 1)}>Next</button>
            </div>
          </>
        )}

      {/* Modals */}
      <CreateAccountModal
        open={createOpen}
        loading={actionLoading}
        onCreate={handleCreate}
        onCancel={() => setCreateOpen(false)}
      />

      <LeverageModal
        open={!!leverageTarget}
        currentLeverage={leverageTarget?.leverage || 100}
        loading={actionLoading}
        onSave={handleLeverage}
        onCancel={() => setLeverageTarget(null)}
      />

      <AssignChallengeModal
        open={!!assignTarget}
        currentRuleId={assignTarget?.rule_id}
        loading={actionLoading}
        onSave={handleAssign}
        onCancel={() => setAssignTarget(null)}
      />

      <ConfirmDialog
        open={!!confirmKind}
        title={confirmKind ? confirmConfig[confirmKind].title : ""}
        message={confirmKind ? confirmConfig[confirmKind].message : ""}
        confirmLabel={confirmKind ? confirmConfig[confirmKind].confirmLabel : "Confirm"}
        destructive={confirmKind ? confirmConfig[confirmKind].destructive : false}
        loading={actionLoading}
        onConfirm={handleConfirm}
        onCancel={() => {
          setConfirmKind(null);
          setConfirmTarget(null);
        }}
      />
    </div>
  );
}
