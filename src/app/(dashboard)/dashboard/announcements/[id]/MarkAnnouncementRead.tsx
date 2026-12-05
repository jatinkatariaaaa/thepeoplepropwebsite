"use client";

import { useEffect } from "react";
import { ANNOUNCEMENT_READ_EVENT } from "@/lib/broadcasts";
import { supabase } from "@/lib/supabase";

export function MarkAnnouncementRead({ id }: { id: string }) {
  useEffect(() => {
    void supabase.rpc("mark_announcement_read", { p_broadcast_id: id }).then(({ error }) => {
      if (!error) window.dispatchEvent(new Event(ANNOUNCEMENT_READ_EVENT));
    });
  }, [id]);
  return null;
}
