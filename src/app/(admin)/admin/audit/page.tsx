"use client";

import { useState, useEffect, useRef, useEffectEvent } from "react";
import { AdminTable } from "@/components/admin/AdminTable";
import { AdminModal } from "@/components/admin/AdminModal";
import { ColumnDef } from "@tanstack/react-table";
import { ist } from "../operations/model";
import { Activity, Search, ShieldAlert, ListFilter as Filter, X, RefreshCw, User, MousePointer, Globe, Clock } from "lucide-react";
import { toast } from "sonner";
import { useAdminRole } from "@/lib/admin-context";

type ModuleFilter = string;
type AuditEvent = {id:string;admin_email:string;action:string;entity_type:string;entity_id:string;created_at:string;user_agent:string;ip_address:string;old_value:unknown;new_value:unknown};

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const { role: myRole } = useAdminRole();
  const isSuperAdmin = myRole === "super_admin";

  const [selectedLog, setSelectedLog] = useState<AuditEvent|null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Filters
  const [actionFilter, setActionFilter] = useState("");
  const [moduleFilter, setModuleFilter] = useState<ModuleFilter>("all");
  const [adminEmail, setAdminEmail] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [page,setPage] = useState(1);
  const [total,setTotal] = useState(0);
  const seq=useRef(0);
  const fetchLogs = async (next=1,clear=false) => {
    const request=++seq.current;
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter) params.set("action", actionFilter);
      if (moduleFilter !== "all") params.set("entity_type", moduleFilter);
      if (adminEmail) params.set("admin_email", adminEmail);
      if (searchQuery) params.set("search", searchQuery);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if(clear) Array.from(params.keys()).forEach(key=>params.delete(key));
      params.set("limit", "60");
      params.set("page",String(next));

      const res = await fetch(`/api/admin/audit?${params.toString()}`);
      const data = await res.json();
      if(request!==seq.current)return;
      if (data.error) throw new Error(data.error);
      if (data.logs) { setLogs(data.logs);setTotal(data.total);setPage(next); }
    } catch {
      if(request===seq.current){setLogs([]);setTotal(0);toast.error("Could not load activity. Check the date range and retry.");}
    } finally {
      if(request===seq.current)setLoading(false);
    }
  };

  const loadInitial = useEffectEvent(() => { void fetchLogs(); });
  useEffect(() => {
    const timer = setTimeout(loadInitial, 0);
    return () => clearTimeout(timer);
  }, [isSuperAdmin]);

  const clearFilters = () => {
    setActionFilter("");
    setModuleFilter("all");
    setAdminEmail("");
    setSearchQuery("");
    setFromDate("");
    setToDate("");
    fetchLogs(1,true);
  };

  const getActionColor = (action: string) => {
    if (action.includes("create") || action.includes("assign") || action.includes("approve")) return "text-emerald-600 bg-emerald-50";
    if (action.includes("delete") || action.includes("revoke") || action.includes("ban") || action.includes("reject")) return "text-red-600 bg-red-50";
    if (action.includes("update") || action.includes("edit") || action.includes("modify")) return "text-amber-600 bg-amber-50";
    return "text-blue-600 bg-blue-50";
  };

  const columns: ColumnDef<AuditEvent>[] = [
    {
      accessorKey: "admin_email",
      header: "Admin",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[var(--paper-2)] border border-[var(--border)] flex items-center justify-center">
            <User className="w-3.5 h-3.5 text-[var(--ink-500)]" />
          </div>
          <span className="text-[13px] font-semibold text-[var(--ink-950)]">{row.original.admin_email}</span>
        </div>
      ),
    },
    {
      accessorKey: "action",
      header: "Action",
      cell: ({ row }) => {
        const a = row.original.action;
        return (
          <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold uppercase ${getActionColor(a)}`}>
            {a.replace(/_/g, " ")}
          </span>
        );
      },
    },
    {
      accessorKey: "entity_type",
      header: "Module",
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <MousePointer className="w-3.5 h-3.5 text-[var(--ink-400)]" />
          <span className="text-[12px] font-bold text-[var(--ink-600)] capitalize">{row.original.entity_type}</span>
        </div>
      ),
    },
    {
      accessorKey: "entity_id",
      header: "Entity ID",
      cell: ({ row }) => (
        <span className="text-[10px] text-[var(--ink-400)] font-mono truncate max-w-[120px] block">{row.original.entity_id || "—"}</span>
      ),
    },
    {
      accessorKey: "ip_address",
      header: "IP / Browser",
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1">
            <Globe className="w-3 h-3 text-[var(--ink-400)]" />
            <span className="text-[11px] font-mono text-[var(--ink-500)]">{row.original.ip_address || "—"}</span>
          </div>
          <span className="text-[9px] text-[var(--ink-300)] truncate max-w-[150px] block">{row.original.user_agent ? row.original.user_agent.split(" ")[0] : "—"}</span>
        </div>
      ),
    },
    {
      accessorKey: "created_at",
      header: "Timestamp",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Clock className="w-3 h-3 text-[var(--ink-400)]" />
          <span className="text-[12px] text-[var(--ink-600)]">{ist(row.original.created_at)}</span>
        </div>
      ),
    },
    {
      id: "actions",
      header: "Details",
      cell: ({ row }) => (
        <button
          onClick={() => { setSelectedLog(row.original); setIsModalOpen(true); }}
          className="text-[12px] font-bold text-[var(--ink-950)] hover:underline"
        >
          View Diff
        </button>
      ),
    },
  ];

  return (
    <div className="max-w-7xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out pb-12">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-[var(--ink-950)] flex items-center gap-2">
          <Activity className="w-6 h-6" /> Admin Activity History
        </h1>
        <p className="text-[var(--ink-500)] mt-1">Review recorded changes by employee, module and date. All times are in IST.</p>
      </div>

      {!isSuperAdmin ? (
        <div className="bg-red-50 border border-red-200 text-red-800 p-6 rounded-2xl flex flex-col items-center justify-center text-center gap-3">
          <ShieldAlert className="w-12 h-12 text-red-400" />
          <div>
            <h2 className="font-bold text-lg mb-1">Access Restricted</h2>
            <p className="text-sm">Only Super Admins have permission to view the global activity logs for security reasons.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Filters */}
          <div className="bg-white rounded-2xl border border-[var(--border)] p-4 shadow-sm mb-6">
            <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-400)]" />
                  <input
                    type="text"
                    placeholder="Action, module, ID or email"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && fetchLogs()}
                    className="pl-9 pr-4 py-2 border border-[var(--border)] rounded-xl text-sm outline-none focus:ring-2 focus:ring-[var(--ink-950)] w-64"
                  />
                </div>
                <select
                  value={moduleFilter}
                  onChange={(e) => setModuleFilter(e.target.value as ModuleFilter)}
                  className="px-3 py-2 border border-[var(--border)] rounded-xl text-sm outline-none bg-white"
                >
                  <option value="all">All Modules</option>
                  {["user","admin_roles","staff_member","customer_360","maintenance","instrument_pause","business_cost","payout","trading_account","trading_accounts","admin_settings","support_ticket","tpp_coupons","affiliate","broadcast","certificate","faq","stipend","contest_claims","contest_entries","referral_signups","kyc_document","payment_gateway","payment","purchases","cms"].sort().map(k=><option key={k} value={k}>{k.replaceAll("_"," ")}</option>)}
                </select>
                <input
                  type="text"
                  placeholder="Admin email..."
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && fetchLogs()}
                  className="px-3 py-2 border border-[var(--border)] rounded-xl text-sm outline-none w-48"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={clearFilters}
                  className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-[var(--ink-500)] hover:text-[var(--ink-950)] rounded-xl hover:bg-[var(--paper-2)] transition-colors"
                >
                  <X className="w-3.5 h-3.5" /> Clear
                </button>
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-[var(--ink-500)] hover:text-[var(--ink-950)] rounded-xl hover:bg-[var(--paper-2)] transition-colors"
                >
                  <Filter className="w-3.5 h-3.5" /> Filters
                </button>
                <button
                  onClick={()=>fetchLogs()}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-4 py-2 bg-[var(--ink-950)] text-white rounded-xl text-sm font-bold hover:bg-black disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
                </button>
              </div>
            </div>

            {showFilters && (
              <div className="mt-4 pt-4 border-t border-[var(--border)] flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-[var(--ink-500)]">From:</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm outline-none bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-[var(--ink-500)]">To:</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm outline-none bg-white"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Action name..."
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="border border-[var(--border)] rounded-lg px-2 py-1.5 text-sm outline-none w-40"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-4 text-sm mb-3">
            <span className="mr-auto">{total} events · Batch {page} of {Math.max(1,Math.ceil(total/60))}</span>
            <button disabled={loading||page<=1} className="disabled:opacity-40" onClick={()=>fetchLogs(page-1)}>Newer</button>
            <button disabled={loading||page*60>=total} className="disabled:opacity-40" onClick={()=>fetchLogs(page+1)}>Older</button>
          </div>
          <AdminTable key={page} data={logs} columns={columns} loading={loading} pageSize={15} />

          <AdminModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            title="Action Details"
            size="lg"
          >
            {selectedLog && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-[var(--paper-2)] rounded-xl border border-[var(--border)]">
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">Admin</p>
                    <p className="text-sm font-semibold truncate">{selectedLog.admin_email}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">Action</p>
                    <p className="text-sm font-semibold uppercase text-blue-600">{selectedLog.action.replace(/_/g, " ")}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">Module</p>
                    <p className="text-sm font-semibold capitalize">{selectedLog.entity_type}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">Timestamp</p>
                    <p className="text-sm font-semibold">{ist(selectedLog.created_at)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink-950)] mb-2 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-red-500"></span> Old Value
                    </h3>
                    <div className="bg-red-50 border border-red-100 rounded-xl p-4 overflow-x-auto">
                      <pre className="text-[11px] font-mono text-red-900">
                        {selectedLog.old_value != null ? JSON.stringify(selectedLog.old_value, null, 2) : "null"}
                      </pre>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink-950)] mb-2 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span> New Value
                    </h3>
                    <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4 overflow-x-auto">
                      <pre className="text-[11px] font-mono text-emerald-900">
                        {selectedLog.new_value != null ? JSON.stringify(selectedLog.new_value, null, 2) : "null"}
                      </pre>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-[var(--border)] grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">IP Address</p>
                    <p className="text-sm font-mono text-[var(--ink-600)]">{selectedLog.ip_address || "—"}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[var(--ink-400)] uppercase tracking-wider mb-1">Browser</p>
                    <p className="text-sm text-[var(--ink-600)] truncate">{selectedLog.user_agent || "—"}</p>
                  </div>
                </div>

                <div className="pt-2">
                  <p className="text-[11px] text-[var(--ink-400)] font-mono">ID: {selectedLog.id}</p>
                </div>
              </div>
            )}
          </AdminModal>
        </>
      )}
    </div>
  );
}
