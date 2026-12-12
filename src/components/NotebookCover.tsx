import { BookOpen, Save } from "lucide-react";
import { useState } from "react";
import { useNotebookCover } from "@/lib/notebooks";
import { cn } from "@/lib/utils";

export const NOTEBOOK_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const NOTEBOOK_COVER_MAX_BYTES = 2 * 1024 * 1024;

type NotebookCoverVariant = "default" | "gallery";

export const notebookGalleryCardClass =
  "overflow-hidden rounded-xl border border-border bg-card text-card-foreground motion-safe:transition-[translate,border-color,box-shadow] motion-safe:duration-150 [@media(hover:hover)]:hover:border-ring/60 [@media(hover:hover)]:motion-safe:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md focus-within:border-ring/60";

export const notebookGalleryTitleClass =
  "font-display text-lg leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-xl";

export function NotebookCover({ src, isDefault = false, variant = "default" }: {
  src: string | null | undefined;
  isDefault?: boolean;
  variant?: NotebookCoverVariant;
}) {
  const [failed, setFailed] = useState<string>();
  const showImage = !!src && src !== failed;
  if (variant === "gallery") {
    const Icon = isDefault ? Save : BookOpen;
    return (
      <div className="relative grid aspect-[16/10] w-full place-items-center overflow-hidden border-b border-border bg-muted">
        {showImage ? (
          <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
            onError={() => setFailed(src)} />
        ) : (
          <div aria-hidden="true" data-default-notebook-cover={isDefault || undefined} className={cn(
            "absolute inset-0 grid place-items-center",
            isDefault ? "bg-accent text-primary-text" : "bg-secondary text-muted-foreground",
          )}>
            <div className="absolute inset-y-0 left-[10%] w-px bg-current opacity-20" />
            <div className="relative grid h-[70%] max-h-32 aspect-[3/4] place-items-center rounded-r-xl rounded-l-sm border border-current/25 bg-background/25 shadow-md">
              <div className="absolute inset-y-0 left-2 border-l border-current/25" />
              <Icon className="size-7 sm:size-9" strokeWidth={1.65} />
              <div className="absolute right-2 bottom-2.5 left-5 border-t border-current/25" />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted text-primary">
      {!showImage && (isDefault ? (
        <div aria-hidden="true" data-default-notebook-cover
          className="grid size-16 place-items-center rounded-2xl border border-primary/25 bg-background/60 text-primary shadow-sm">
          <Save className="size-9" strokeWidth={1.75} />
        </div>
      ) : (
        <BookOpen aria-hidden="true" className="size-9 opacity-70" />
      ))}
      {showImage && (
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(src)} />
      )}
    </div>
  );
}

export function SavedNotebookCover({ userId, id, revision, isDefault, variant }: {
  userId: string;
  id: string;
  revision: string | null;
  isDefault: boolean;
  variant?: NotebookCoverVariant;
}) {
  const cover = useNotebookCover(userId, id, revision);
  return <NotebookCover src={cover.data} isDefault={isDefault} variant={variant} />;
}
