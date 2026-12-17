/**
 * Supabase falls back to the configured site URL if a reset destination is
 * unavailable. Forward only password recovery fragments from the homepage.
 */
export function RecoveryRedirect() {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `(() => {
          const hash = new URLSearchParams(window.location.hash.slice(1));
          if (hash.get("error_code") === "otp_expired") {
            window.location.replace("/auth/reset-password");
          } else if (hash.get("type") === "recovery" && hash.has("access_token") && hash.has("refresh_token")) {
            window.location.replace("/auth/reset-password" + window.location.hash);
          }
        })();`,
      }}
    />
  );
}
