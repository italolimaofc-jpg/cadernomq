import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** Inline filters on desktop; on phones a "Filtros (n)" button opening a bottom sheet. */
export function FilterPanel({ active, children, className, top }: { active: number; children: ReactNode; className?: string; top?: ReactNode }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  if (!mobile) return <div className={className}>{top}{children}</div>;
  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <div className="flex items-end gap-2">
          {top && <div className="min-w-0 flex-1">{top}</div>}
          <SheetTrigger asChild>
            <button className="chip flex shrink-0 items-center gap-2">
              <SlidersHorizontal className="size-[18px]" /> Filtros
              {active > 0 && (
                <span className="rounded-full bg-secondary px-1.5 text-xs text-foreground">
                  {active}
                </span>
              )}
            </button>
          </SheetTrigger>
        </div>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          <SheetHeader><SheetTitle>Filtros</SheetTitle></SheetHeader>
          <div className="mt-4 grid gap-3">{children}</div>
          <button className="btn-primary mt-5 w-full" onClick={() => setOpen(false)}>Ver questões</button>
        </SheetContent>
      </Sheet>
    </>
  );
}
