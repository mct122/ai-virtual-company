import { DEMO_NOTICE, isDemoMode } from "@/lib/demo";

// Server component: shown on every page when DEMO_MODE=true.
export function DemoBanner() {
  if (!isDemoMode()) return null;
  return (
    <div className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 text-xs px-4 py-1.5">
      {DEMO_NOTICE} All staff and clients are fictional.
    </div>
  );
}
