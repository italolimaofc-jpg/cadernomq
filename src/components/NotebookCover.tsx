import { BookOpen } from "lucide-react";
import { useState } from "react";
import { useNotebookCover } from "@/lib/notebooks";

export const NOTEBOOK_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const NOTEBOOK_COVER_MAX_BYTES = 2 * 1024 * 1024;

export function NotebookCover({ src }: { src: string | null | undefined }) {
  const [failed, setFailed] = useState<string>();
  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted text-primary">
      <BookOpen aria-hidden="true" className="size-9 opacity-70" />
      {src && src !== failed && (
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(src)} />
      )}
    </div>
  );
}

export function SavedNotebookCover({ userId, id, revision }: { userId: string; id: string; revision: string | null }) {
  const cover = useNotebookCover(userId, id, revision);
  return <NotebookCover src={cover.data} />;
}
