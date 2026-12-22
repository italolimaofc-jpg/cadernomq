import type { ReactNode, Ref } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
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

type BankFiltersProps = {
  total?: number | undefined;
  search?: ReactNode;
  primary: ReactNode;
  applied?: ReactNode;
  count: number;
  trigger: ReactNode;
  triggerRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
};

export function BankFilters({
  total,
  search,
  primary,
  applied,
  count,
  trigger,
  triggerRef,
  children,
}: BankFiltersProps) {
  const mobile = useIsMobile();
  if (!mobile || isNativeShell) {
    return (
      <>
        {search ? (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,auto)] sm:items-end">
            {search}
            {primary}
          </div>
        ) : (
          primary
        )}
        {applied}
        <details className="group min-w-0">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
            {trigger}
          </summary>
          {children}
        </details>
      </>
    );
  }
  return (
    <>
      {search}
      <Sheet>
        <SheetTrigger
          ref={triggerRef}
          className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-medium"
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          Filtros{count > 0 && ` (${count})`}
        </SheetTrigger>
        <SheetContent
          side="bottom"
          className="bank-sheet overflow-y-auto grid max-h-[85dvh] grid-cols-1 rounded-t-3xl px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          <SheetTitle className="pr-10">Filtros</SheetTitle>
          <SheetDescription>Os resultados são atualizados a cada escolha.</SheetDescription>
          {primary}
          {children}
          <SheetClose className="btn-primary min-h-11 w-full">
            {total === undefined ? "Ver questões" : "Ver " + total + " questões"}
          </SheetClose>
        </SheetContent>
      </Sheet>
      {applied}
    </>
  );
}

export function BankListControls({
  heading,
  order,
  children,
  studyControls,
  simulation,
}: {
  heading: ReactNode;
  order: ReactNode;
  children: ReactNode;
  studyControls?: ReactNode;
  simulation?: ReactNode;
}) {
  const mobile = useIsMobile();
  if (!isNativeShell && studyControls) {
    const listOptions = (
      <>
        <div className="public-bank-order-row">
          {order}
          {simulation}
        </div>
        <div role="group" aria-label="Organizar questões" className="public-bank-management">
          <span className="public-bank-management-label">Organizar</span>
          {children}
        </div>
      </>
    );
    return (
      <div className="public-bank-toolbar">
        <div className="public-bank-header-row">
          {heading}
          <div className="public-bank-study-controls">{studyControls}</div>
        </div>
        {mobile ? (
          <details className="bank-actions group/actions min-w-0">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
              Opções da lista
              <ChevronDown className="size-4 group-open/actions:rotate-180" aria-hidden="true" />
            </summary>
            <div className="grid min-w-0 gap-3">{listOptions}</div>
          </details>
        ) : (
          listOptions
        )}
      </div>
    );
  }
  if (!mobile || isNativeShell) {
    return (
      <>
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          {heading}
          {order}
        </div>
        {children}
      </>
    );
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2">
      {heading}
      <details className="bank-actions group/actions min-w-0 open:w-full">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium">
          Opções da lista
          <ChevronDown className="size-4 group-open/actions:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid min-w-0 gap-3">
          {order}
          {children}
        </div>
      </details>
    </div>
  );
}
