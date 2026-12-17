"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Eye, Plus } from "lucide-react";
import { toast } from "sonner";

type DemoLogin = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
  active: boolean;
};

const DURATIONS = [
  { hours: 24, label: "24 hours" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" },
];

/**
 * Read-only demo logins (admin_demo_access): an account that can open every admin page and change nothing,
 * with keys and passwords hidden. For showing the panel to someone outside the team.
 */
export function DemoLogins() {
  const [logins, setLogins] = useState<DemoLogin[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/demo-access", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load demo logins");
        if (active) setLogins(data.logins ?? []);
      })
      .catch((e: Error) => { if (active) toast.error(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [version]);

  const grant = async () => {
    if (!email.trim()) return toast.error("Enter the demo account's email");
    setBusy(true);
    try {
      const res = await fetch("/api/admin/demo-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), hours }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not grant demo access");
      toast.success("Demo access granted");
      setEmail("");
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (login: DemoLogin) => {
    if (!confirm(`End demo access for ${login.email ?? "this account"} now?`)) return;
    try {
      const res = await fetch(`/api/admin/demo-access?user_id=${login.user_id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not revoke");
      toast.success("Demo access ended");
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <section className="mt-10">
      <h2 className="text-lg font-bold text-[var(--ink-950)] flex items-center gap-2">
        <Eye className="w-5 h-5" /> Demo logins (read-only)
      </h2>
      <p className="text-[var(--ink-500)] text-sm mt-1 mb-4 max-w-3xl">
        A demo login opens every admin page with your real data, but every change is refused and keys and
        passwords are hidden. Access ends by itself at the time shown, or when you press Revoke. Create the
        account first by signing up on the website with its email (you choose the password there).
      </p>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Demo account's email"
          className="flex-1 border border-[var(--border)] rounded-xl p-2.5 outline-none focus:border-[var(--ink-950)] bg-white"
        />
        <select
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
          className="border border-[var(--border)] rounded-xl p-2.5 outline-none focus:border-[var(--ink-950)] bg-white"
          aria-label="Access length"
        >
          {DURATIONS.map((d) => <option key={d.hours} value={d.hours}>{d.label}</option>)}
        </select>
        <button
          onClick={grant}
          disabled={busy}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-[var(--ink-950)] text-white rounded-xl font-bold hover:bg-black transition-colors disabled:opacity-60"
        >
          <Plus className="w-4 h-4" /> Grant demo access
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-white">
        <table className="w-full min-w-[640px] text-[13px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--ink-500)] border-b border-[var(--border)]">
              <th className="p-3">Account</th><th className="p-3">Granted</th><th className="p-3">Ends</th><th className="p-3">Status</th><th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="p-3 text-[var(--ink-500)]" colSpan={5}>Loading…</td></tr>
            ) : logins.length === 0 ? (
              <tr><td className="p-3 text-[var(--ink-500)]" colSpan={5}>No demo logins yet.</td></tr>
            ) : logins.map((login) => (
              <tr key={login.user_id} className="border-b border-[var(--border)] last:border-0">
                <td className="p-3">
                  <p className="font-semibold text-[var(--ink-950)]">{login.display_name || "—"}</p>
                  <p className="text-xs text-[var(--ink-400)]">{login.email ?? login.user_id}</p>
                </td>
                <td className="p-3">{format(new Date(login.granted_at), "MMM dd, yyyy HH:mm")}</td>
                <td className="p-3">{format(new Date(login.revoked_at ?? login.expires_at), "MMM dd, yyyy HH:mm")}</td>
                <td className="p-3">
                  <span className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                    login.active ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"
                  }`}>
                    {login.active ? "Active" : login.revoked_at ? "Revoked" : "Expired"}
                  </span>
                </td>
                <td className="p-3 text-right">
                  {login.active && (
                    <button
                      onClick={() => revoke(login)}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50"
                    >
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
