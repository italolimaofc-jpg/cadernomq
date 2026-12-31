import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// One observer for the whole app. CSS owns the animation, including reduced motion.
let observer: IntersectionObserver | undefined;
function useShimmer<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !window.IntersectionObserver) return;
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries)
        entry.target.toggleAttribute("data-visible", entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer?.unobserve?.(node);
  }, []);
  return ref;
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      ref={useShimmer<HTMLDivElement>()}
      aria-hidden="true"
      className={cn("skeleton rounded-md", className)}
      {...props}
    />
  );
}

/** A decorative skeleton in phrasing-only containers (e.g. a button or span). */
export function ImageSkeleton({ className }: { className?: string }) {
  return (
    <span
      ref={useShimmer<HTMLSpanElement>()}
      aria-hidden="true"
      className={cn("skeleton rounded-md", className)}
    />
  );
}

export function LoadingLine({ label, className }: { label: string; className?: string }) {
  return (
    <span role="status" className="inline-block max-w-full align-middle">
      <span className="sr-only">{label}</span>
      <span
        ref={useShimmer<HTMLSpanElement>()}
        aria-busy="true"
        className={cn("skeleton block h-3 w-36 max-w-full rounded", className)}
      />
    </span>
  );
}

function repeat(n: number, render: (i: number) => ReactNode) {
  return Array.from({ length: n }, (_, i) => render(i));
}

function TextLines({ count = 3 }: { count?: number }) {
  return (
    <div className="min-w-0 flex-1 space-y-3">
      {repeat(count, (i) => (
        <Skeleton
          key={i}
          className={i === count - 1 ? "h-3 w-3/5" : i % 2 ? "h-3 w-11/12" : "h-3 w-full"}
        />
      ))}
    </div>
  );
}

function Rows({ people = false, decks = false, count = 4 }) {
  return (
    <div className={cn("divide-y divide-border", decks && "flashcard-shelf-list")}>
      {repeat(count, (i) => (
        <div
          key={i}
          className={cn("flex items-center gap-3 py-3", decks && "flashcard-shelf-row min-h-20")}
        >
          <Skeleton
            className={cn(
              "size-10 shrink-0 rounded-lg",
              people && "rounded-full",
              decks && "size-11",
            )}
          />
          <div className="min-w-0 flex-1">
            <div className={i % 2 ? "max-w-48" : "max-w-64"}>
              <TextLines count={2} />
            </div>
          </div>
          <Skeleton className="h-8 w-14 rounded-lg sm:w-24" />
        </div>
      ))}
    </div>
  );
}

function Stats() {
  return (
    <div className="grid grid-cols-3 gap-3">
      {repeat(3, (i) => (
        <div key={i} className="space-y-3 py-2">
          <Skeleton className="h-3 w-3/4 max-w-28" />
          <Skeleton className="h-7 w-1/2 max-w-16" />
        </div>
      ))}
    </div>
  );
}

function Chart() {
  return (
    <div className="flex h-52 items-end gap-2 border-b border-l border-border px-3 pt-4">
      {[38, 55, 32, 60, 75, 49, 70, 58, 81, 69, 90, 64, 78, 96].map((h, i) => (
        <Skeleton key={i} className="flex-1 rounded-b-none" style={{ height: h + "%" }} />
      ))}
    </div>
  );
}

function Table() {
  return (
    <div className="divide-y divide-border">
      {repeat(6, (i) => (
        <div key={i} className="flex items-center gap-4 py-4">
          <Skeleton className="size-5" />
          <Skeleton className={i % 2 ? "mr-auto h-3 w-2/5" : "mr-auto h-3 w-1/3"} />
          <Skeleton className="hidden h-3 w-1/5 sm:block" />
          <Skeleton className="h-3 w-12" />
        </div>
      ))}
    </div>
  );
}

function Question({ daily = false }) {
  return (
    <div className={cn("space-y-5", !daily && "paper-card p-4 sm:p-6")}>
      {!daily && (
        <div className="flex items-center gap-3">
          <Skeleton className="size-9" />
          <Skeleton className="h-5 w-2/5" />
          <Skeleton className="ml-auto size-8" />
        </div>
      )}
      <TextLines count={daily ? 3 : 4} />
      <div className="space-y-2">
        {repeat(4, (i) => (
          <div
            key={i}
            className={cn(
              "flex items-center gap-3 rounded-xl border border-border px-3 py-2",
              daily ? "min-h-11" : "min-h-12",
            )}
          >
            <Skeleton
              className={daily ? "size-4 shrink-0 rounded-full" : "size-7 shrink-0 rounded-full"}
            />
            <Skeleton className={i % 2 ? "h-3 w-2/3" : "h-3 w-4/5"} />
          </div>
        ))}
      </div>
      <Skeleton className="h-11 w-32 rounded-lg" />
    </div>
  );
}

function Layout({ kind }: { kind: LoadingKind }) {
  switch (kind) {
    case "question":
      return <Question />;
    case "daily":
      return <Question daily />;
    case "index":
      return (
        <div className="space-y-3">
          <Skeleton className="h-4 w-36 max-w-full" />
          <div className="bank-question-grid">
            {repeat(30, (i) => (
              <Skeleton key={i} className="h-9 max-sm:h-11" />
            ))}
          </div>
          <div className="flex gap-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-20" />
          </div>
        </div>
      );
    case "notebooks":
      return (
        <div className="notebook-grid grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {repeat(4, (i) => (
            <div key={i} className="paper-card overflow-hidden border">
              <div className="grid aspect-[4/4.3] place-items-center px-3 pt-2 pb-4">
                <Skeleton className="size-full max-w-[11.5rem] rounded-l-sm rounded-r-xl" />
              </div>
              <div className="space-y-2.5 p-3 sm:p-4">
                <Skeleton className="h-[21px] w-3/4" />
                <div className="flex h-5 items-center justify-between">
                  <Skeleton className="h-3 w-2/5" />
                  <Skeleton className="size-4" />
                </div>
              </div>
            </div>
          ))}
        </div>
      );
    case "kits":
    case "catalog":
      return (
        <div
          className={cn(
            "grid gap-3 sm:grid-cols-2",
            kind === "catalog" && "lg:grid-cols-3 xl:grid-cols-4",
          )}
        >
          {repeat(6, (i) => (
            <div key={i} className="paper-card flex min-h-28 items-start gap-3 p-4">
              <Skeleton className="size-10 rounded-lg" />
              <TextLines />
            </div>
          ))}
        </div>
      );
    case "materials":
      return (
        <div className="space-y-3 overflow-hidden">
          <Skeleton className="h-5 w-40" />
          <ul className="summary-cover-rail !overflow-hidden">
            {repeat(4, (i) => (
              <li key={i} className="space-y-3">
                <Skeleton className="aspect-[16/10] rounded-xl max-[600px]:aspect-[1.2]" />
                <TextLines count={2} />
              </li>
            ))}
          </ul>
        </div>
      );
    case "calendar":
      return (
        <div className="planning-card min-w-0">
          <div className="planning-card-heading">
            <Skeleton className="size-[52px]" />
            <TextLines count={2} />
          </div>
          <div className="planning-card-content space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="size-9" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="size-9" />
            </div>
            <div className="grid grid-cols-7 gap-1">
              {repeat(35, (i) => (
                <Skeleton
                  key={i}
                  className="planning-calendar-day aspect-square w-full rounded-lg"
                />
              ))}
            </div>
          </div>
        </div>
      );
    case "profile":
      return (
        <div className="mt-4 space-y-5 text-center">
          <Skeleton className="mx-auto size-[102px] rounded-full" />
          <Skeleton className="mx-auto h-6 w-40" />
          <TextLines count={2} />
          <Stats />
          <Rows people count={2} />
        </div>
      );
    case "stats":
      return <Stats />;
    case "chart":
      return <Chart />;
    case "table":
      return <Table />;
    case "filters":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {repeat(2, (i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-11 rounded-lg" />
            </div>
          ))}
        </div>
      );
    case "flashcardStats":
      return (
        <div className="grid min-w-0 gap-5 md:grid-cols-2">
          <div className="space-y-4 border-t border-border pt-3">
            <Skeleton className="h-4 w-36" />
            <div className="grid h-[220px] place-items-center">
              <Skeleton className="grid size-40 max-w-full place-items-center rounded-full">
                <span className="size-[100px] rounded-full bg-background" />
              </Skeleton>
            </div>
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="space-y-4 border-t border-border pt-3">
            <Skeleton className="h-4 w-2/3" />
            <Chart />
            <Skeleton className="h-4 w-36" />
          </div>
        </div>
      );
    case "monitor":
      return (
        <div className="space-y-6">
          <Skeleton className="h-4 w-3/5 max-w-96" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {repeat(4, (i) => (
              <div key={i} className="paper-card space-y-4 p-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-7 w-1/3" />
                <Skeleton className="h-2" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ))}
          </div>
          <div className="paper-card space-y-4 p-5">
            <Skeleton className="h-5 w-36" />
            <div className="grid gap-4 md:grid-cols-3">
              {repeat(3, (i) => (
                <Chart key={i} />
              ))}
            </div>
          </div>
        </div>
      );
    case "areas":
      return (
        <div className="grid gap-1">
          {repeat(4, (i) => (
            <div className="study-catalog-row paper-card flex items-center gap-3 p-4" key={i}>
              <Skeleton className="size-11 shrink-0 rounded-lg" />
              <div className="w-56 max-w-[65%]">
                <TextLines count={2} />
              </div>
            </div>
          ))}
        </div>
      );
    case "performance":
      return (
        <div className="space-y-5">
          <Stats />
          <Chart />
        </div>
      );
    case "incidence":
      return (
        <div className="space-y-4">
          <Stats />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <Table />
            <div className="space-y-4 p-3">
              <TextLines count={2} />
              <Rows count={3} />
            </div>
          </div>
        </div>
      );
    case "groups":
      return (
        <div className="group-workspace">
          <div className="group-conversation-list gap-4 p-4">
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-11 w-full" />
            <Rows people />
          </div>
          <div className="group-empty-room self-center px-10">
            <TextLines count={2} />
          </div>
        </div>
      );
    case "account":
      return (
        <div className="rounded-xl border border-border px-3">
          <Rows people count={1} />
        </div>
      );
    case "people":
      return <Rows people />;
    case "decks":
      return <Rows decks />;
    case "list":
      return <Rows />;
    case "messages":
      return (
        <div className="space-y-4">
          {repeat(4, (i) => (
            <div key={i} className={cn("flex w-4/5 gap-3", i % 2 && "ml-auto flex-row-reverse")}>
              <Skeleton className="size-9 rounded-full" />
              <TextLines count={2} />
            </div>
          ))}
        </div>
      );
    case "image":
      return <Skeleton className="mx-auto aspect-video max-h-72 w-full rounded-xl" />;
    case "editor":
      return (
        <div className="space-y-5 p-4">
          <Skeleton className="h-11" />
          <TextLines count={5} />
          <TextLines count={4} />
        </div>
      );
    case "summary":
      return (
        <div className="space-y-6 py-4">
          <Skeleton className="h-7 w-2/3" />
          <TextLines count={5} />
          <TextLines count={5} />
        </div>
      );
    case "text":
      return <TextLines />;
  }
}

export type LoadingKind =
  | "question"
  | "daily"
  | "index"
  | "notebooks"
  | "catalog"
  | "kits"
  | "materials"
  | "calendar"
  | "profile"
  | "account"
  | "groups"
  | "stats"
  | "chart"
  | "table"
  | "flashcardStats"
  | "filters"
  | "monitor"
  | "areas"
  | "performance"
  | "incidence"
  | "people"
  | "decks"
  | "list"
  | "messages"
  | "image"
  | "editor"
  | "summary"
  | "text";

export function LoadingBlock({
  kind,
  label,
  className,
}: {
  kind: LoadingKind;
  label: string;
  className?: string | undefined;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      data-loading-layout={kind}
      className={cn("min-w-0", className)}
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        <Layout kind={kind} />
      </div>
    </div>
  );
}
