import type { ReactNode } from "react";
import { isNativeShell } from "@/lib/platform";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

export function BankFilters({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  const mobile = useIsMobile();
  if (!mobile || isNativeShell) {
    return (
      <details className="group min-w-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
          {trigger}
        </summary>
        {children}
      </details>
    );
  }
  return (
    <Sheet>
      <SheetTrigger className="flex min-h-11 items-center gap-2 text-sm font-medium">
        {trigger}
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="max-h-[85dvh] rounded-t-3xl px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <SheetTitle>Mais filtros</SheetTitle>
        <SheetDescription>Os resultados são atualizados a cada escolha.</SheetDescription>
        {children}
        <SheetClose className="btn-primary mt-4 min-h-11 w-full">Ver questões</SheetClose>
      </SheetContent>
    </Sheet>
  );
}
