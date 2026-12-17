type Purchase = { price_amount?: number | string | null; payment_status?: string | null };

export function SalesSummary({ records }: { records: Purchase[] }) {
  const paid = records.filter(row => row.payment_status === "paid");
  const gross = paid.reduce((sum, row) => sum + Math.round(Number(row.price_amount ?? 0) * 100), 0);
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  return (
    <div className="metric-strip mb-5">
      <div className="ops-panel"><small>Paid volume</small><b>{usd.format(gross / 100)}</b></div>
      <div className="ops-panel"><small>Paid orders</small><b>{paid.length} / {records.length}</b></div>
      <div className="ops-panel"><small>Average paid order</small><b>{paid.length ? usd.format(gross / 100 / paid.length) : "—"}</b></div>
    </div>
  );
}
