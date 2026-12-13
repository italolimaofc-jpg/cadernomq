import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export function FlashcardComplement({ text, children }: { text: string; children?: ReactNode }) {
  if (!text) return null;
  return (
    <details className="group rounded-xl border border-border bg-card text-left">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-2 text-sm font-semibold text-primary-text focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        Complemento <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border px-4 py-3">
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{text}</p>
        {children}
      </div>
    </details>
  );
}
