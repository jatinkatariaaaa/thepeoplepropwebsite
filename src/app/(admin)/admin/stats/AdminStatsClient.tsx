"use client";

import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions } from "@/lib/auth-cookies";
import { Edit2, Check, X } from "lucide-react";
import { refreshPublicSiteData } from "@/lib/site-data-client";

export function AdminStatsClient({ initialStats }: { initialStats: any[] }) {
  const [stats, setStats] = useState(initialStats);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookieOptions: authCookieOptions }
  );

  async function handleSave(id: string) {
    try {
      const { error } = await supabase.from("tpp_stats").update({ value: editValue }).eq("id", id);
      if (error) throw error;
      refreshPublicSiteData();
      setStats(stats.map(s => s.id === id ? { ...s, value: editValue } : s));
      setEditingId(null);
    } catch (err) {
      console.error(err);
      alert("Failed to save stat");
    }
  }

  return (
    <div className="stat-editor">
      {stats.map(stat => (
        <section key={stat.id} className="ops-panel">
          <header className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">{stat.label}</h2>
            <div className="flex gap-2">
                {editingId === stat.id ? (
                  <>
                    <button aria-label="Save value" onClick={() => handleSave(stat.id)} className="text-green-600 hover:text-green-700">
                      <Check className="w-5 h-5" />
                    </button>
                    <button aria-label="Cancel" onClick={() => setEditingId(null)} className="text-gray-400 hover:text-gray-600">
                      <X className="w-5 h-5" />
                    </button>
                  </>
                ) : (
                  <button aria-label="Edit stat" onClick={() => {
                    setEditValue(stat.value);
                    setEditingId(stat.id);
                  }} className="text-[var(--ws-soft)] hover:text-[var(--ws-ink)]">
                    <Edit2 className="w-4 h-4" />
                  </button>
                )}
            </div>
          </header>
          <div className="my-4">
            {editingId === stat.id ? (
                  <input
                    aria-label={stat.label} type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="w-full border rounded p-1"
                    autoFocus
                  />
                ) : (
                  <span className="text-3xl font-semibold tracking-tight">{stat.value}</span>
                )}
          </div>
          <small>{stat.key_name}</small>
        </section>
      ))}
      {!stats.length && <p>No statistics found.</p>}
    </div>
  );
}
