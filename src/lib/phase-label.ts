export function phaseLabel(phase?: string | null) {
  if (phase === "challenge") return "Phase 1";
  if (phase === "verification") return "Phase 2";
  return phase?.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase()) || "—";
}
