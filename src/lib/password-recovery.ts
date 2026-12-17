import { createClient } from "@supabase/supabase-js";

export const RESET_PASSWORD_PATH = "/auth/reset-password";
export const RESET_LINK_ERROR = "This reset link is invalid or has expired. Request a new link to try again.";

// Recovery links work in the browser that opens the email, even when it is
// different from the browser that requested the link. Keep its session separate
// from the shared dashboard and terminal session.
export function createRecoveryClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        flowType: "implicit",
        storageKey: "tpp-password-recovery",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
