import { useEffect, useState } from "react";
import { Camera, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function GroupCover({
  name,
  url,
  className = "size-12",
}: {
  name: string;
  url?: string | undefined;
  className?: string;
}) {
  const [failed, setFailed] = useState("");
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-brand-wine text-primary-text ${className}`}
      aria-hidden="true"
      title={name}
    >
      {url && url !== failed ? (
        <img alt="" src={url} className="size-full object-cover" onError={() => setFailed(url)} />
      ) : (
        <Users className="size-6" aria-hidden="true" />
      )}
    </span>
  );
}

export function GroupPhotoField({
  file,
  setFile,
  existing,
  hasExisting,
  remove,
  setRemove,
  disabled,
}: {
  file: File | null;
  setFile: (file: File | null) => void;
  existing?: string | undefined;
  hasExisting?: boolean;
  remove?: boolean;
  setRemove?: (value: boolean) => void;
  disabled?: boolean;
}) {
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <GroupCover
        name="Foto do grupo"
        url={preview || (!remove ? existing : undefined)}
        className="size-16"
      />
      <div className="min-w-0 space-y-1">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
          <Camera className="size-4" /> Escolher foto do grupo
          <input
            aria-label="Escolher foto do grupo"
            disabled={disabled}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const image = e.target.files?.[0];
              e.target.value = "";
              if (!image) return;
              if (
                !["image/jpeg", "image/png", "image/webp"].includes(image.type) ||
                !image.size ||
                image.size > 5 * 1024 * 1024
              ) {
                setError("Escolha uma imagem JPG, PNG ou WebP de até 5 MB.");
                return;
              }
              setError("");
              setFile(image);
              setRemove?.(false);
            }}
          />
        </label>
        {(file || existing || hasExisting) && !remove && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              setFile(null);
              setRemove?.(true);
              setError("");
            }}
          >
            <X className="size-4" /> Remover
          </Button>
        )}
        <p className="text-xs text-muted-foreground">JPG, PNG ou WebP · até 5 MB.</p>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
