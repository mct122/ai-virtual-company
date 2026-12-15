import { Info } from "lucide-react";

/**
 * Fine print (how the demo data was made, how a hint is computed) folded behind one small
 * "i" line, so it is one click away instead of sitting in the reading flow.
 */
export function InfoNote({ label, children, className = "", testId }: {
  label: string; children: React.ReactNode; className?: string; testId?: string;
}) {
  return (
    <details className={`text-xs text-dim ${className}`}>
      <summary className="inline-flex items-center gap-1 cursor-pointer select-none list-none hover:text-fg transition-colors [&::-webkit-details-marker]:hidden">
        <Info className="w-3.5 h-3.5" aria-hidden="true" />{label}
      </summary>
      <p data-testid={testId} className="mt-1.5 max-w-3xl leading-relaxed">{children}</p>
    </details>
  );
}
