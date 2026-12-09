import { BookOpen, Save } from "lucide-react";
import { useState } from "react";
import { useNotebookCover } from "@/lib/notebooks";

export const NOTEBOOK_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const NOTEBOOK_COVER_MAX_BYTES = 2 * 1024 * 1024;

export function NotebookCover({ src, isDefault = false }: { src: string | null | undefined; isDefault?: boolean }) {
  const [failed, setFailed] = useState<string>();
  const showImage = !!src && src !== failed;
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

export function SavedNotebookCover({ userId, id, revision, isDefault }: {
  userId: string;
  id: string;
  revision: string | null;
  isDefault: boolean;
}) {
  const cover = useNotebookCover(userId, id, revision);
  return <NotebookCover src={cover.data} isDefault={isDefault} />;
}
