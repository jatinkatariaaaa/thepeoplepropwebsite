"use client";

import { useEffect, useState } from "react";
import { Download, Search, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { Chip, Empty, PageTitle, Panel, Spinner, btn, field, table, type Tone } from "@/components/dashboard/glass";
import { money, orderLabel, payOrder } from "@/lib/order-payment";

type Purchase = {
  id: string;
  order_id: string | null;
  created_at: string;
  program_key: string | null;
  account_size: number | string | null;
  price_amount: number | string | null;
  payment_method: string | null;
  payment_status: string | null;
  kind: string | null;
  invoice_url: string | null;
};

const STATUS: Record<string, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "emerald" },
  pending: { label: "Waiting for payment", tone: "amber" },
  underpaid: { label: "Underpaid", tone: "red" },
  refunded: { label: "Refunded", tone: "neutral" },
  test: { label: "Test", tone: "neutral" },
};

const METHOD: Record<string, string> = { crypto: "Crypto", referral_reward: "Contest reward", bogo: "Buy one, get one" };

const NOTE: Record<string, string> = { activation: "Funded account fee", referral_reward: "Contest reward", bogo: "Free with your order" };

/** An unpaid order the trader can still pay from here. */
const payable = (p: Purchase) => p.payment_status === "pending" && p.kind === "challenge" && Number(p.price_amount) > 0 && Boolean(p.invoice_url);

export function TransactionsClient() {
  const [transactions, setTransactions] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<string | null>(null);
  const [payError, setPayError] = useState<{ id: string; text: string } | null>(null);

  const pay = async (p: Purchase) => {
    if (!p.order_id) return;
    setPaying(p.id);
    setPayError(null);
    const error = await payOrder(p.order_id);
    if (error) {
      setPayError({ id: p.id, text: error });
      setPaying(null);
    }
  };

  useEffect(() => {
    async function fetchTransactions() {
      const { data: { session } } = await supabase.auth.getSession();

      if (session?.user) {
        const { data } = await supabase
          .from("purchases")
          .select("id, order_id, created_at, program_key, account_size, price_amount, payment_method, payment_status, kind, invoice_url")
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: false });

        if (data) {
          setTransactions(data);
        }
      }
      setLoading(false);
    }

    fetchTransactions();
  }, []);

  return (
    <div className="mx-auto max-w-7xl">
      <PageTitle lead="Transaction" fade="History" lede="View and download your past purchases and payouts.">
        <div className="relative min-w-0 flex-1 sm:flex-none">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-black/40" />
          <input
            type="text"
            placeholder="Search..."
            className={cn(field(), "h-10 rounded-full pl-10 text-[13px] sm:w-64")}
          />
        </div>
        <button className={cn(btn.light, btn.sm)}>
          <Download className="h-4 w-4" />
          Export
        </button>
      </PageTitle>

      <Panel className="overflow-hidden">
        <div className={table.scroll}>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className={table.headRow}>
                <th className={table.th}>Date</th>
                <th className={table.th}>Description</th>
                <th className={table.th}>Amount</th>
                <th className={table.th}>Method</th>
                <th className={table.th}>Status</th>
                <th className={cn(table.th, "text-right")}>Invoice</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12">
                    <Spinner className="mx-auto" />
                  </td>
                </tr>
              ) : transactions.length > 0 ? (
                transactions.map((trx) => (
                  <tr key={trx.id} className={cn(table.row, "group")}>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      <div className="text-[13px] font-medium text-[var(--g-ink)]">
                        {new Date(trx.created_at).toLocaleDateString()}
                      </div>
                      <div className="text-[11px] text-black/40">{trx.order_id ?? `${trx.id.substring(0, 8)}...`}</div>
                    </td>
                    <td className={table.td}>
                      <div className="text-[13px] font-medium text-[var(--g-ink)]">{orderLabel(trx.program_key, trx.account_size)}</div>
                      {NOTE[trx.kind ?? ""] || NOTE[trx.payment_method ?? ""] ? (
                        <div className="text-[11.5px] text-[var(--g-muted-ink)]">{NOTE[trx.kind ?? ""] || NOTE[trx.payment_method ?? ""]}</div>
                      ) : null}
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      <div className="g-num text-[14px] font-semibold text-[var(--g-ink)]">{money(trx.price_amount)}</div>
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      <div className="text-[13px] text-[var(--g-muted-ink)] capitalize">{METHOD[trx.payment_method ?? ""] ?? (trx.payment_method || "—")}</div>
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      <Chip tone={STATUS[trx.payment_status ?? ""]?.tone ?? "neutral"} className="capitalize">
                        {STATUS[trx.payment_status ?? ""]?.label ?? (trx.payment_status || "—")}
                      </Chip>
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap text-right")}>
                      {payable(trx) ? (
                        <div className="flex flex-col items-end gap-1">
                          <button type="button" onClick={() => void pay(trx)} disabled={paying !== null} className={cn(btn.lime, btn.sm)}>
                            {paying === trx.id ? "Opening…" : "Pay now"}
                          </button>
                          {payError?.id === trx.id ? <span role="alert" className="max-w-[220px] text-[11.5px] whitespace-normal text-red-600">{payError.text}</span> : null}
                        </div>
                      ) : (
                        <button className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-black/40 opacity-0 ring-1 ring-transparent transition-all group-hover:opacity-100 hover:bg-white hover:text-[var(--g-ink)] hover:ring-black/10 focus:opacity-100">
                          <FileText className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <Empty icon={FileText} title="No transactions found">
                      Your transaction history will appear here.
                    </Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
