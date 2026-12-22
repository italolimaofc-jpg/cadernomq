import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadImage } from "@/lib/images";

const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** Picks, pastes (Ctrl+V) or removes one flashcard image and chooses front or back. */
export function CardImageField({
  image,
  side,
  onChange,
}: {
  image: string | null;
  side: "front" | "back";
  onChange: (image: string | null, side: "front" | "back") => void;
}) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: Blob | null) {
    if (!file) return;
    if (!ALLOWED.includes(file.type)) {
      toast.error("Use PNG, JPG, WEBP ou GIF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Imagem acima de 10 MB.");
      return;
    }
    setBusy(true);
    try {
      onChange(await uploadImage(file), side);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="space-y-2 rounded border border-dashed border-border p-3 outline-hidden focus:border-primary"
      tabIndex={0}
      onPaste={(e) => {
        const item = Array.from(e.clipboardData?.items ?? []).find((i) =>
          i.type.startsWith("image/"),
        );
        if (item) {
          e.preventDefault();
          void upload(item.getAsFile());
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-widest text-muted-foreground">Imagem</span>
        <button
          type="button"
          className="chip"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Enviando…" : image ? "Trocar" : "Escolher"}
        </button>
        {image && (
          <button type="button" className="chip" onClick={() => onChange(null, side)}>
            Remover
          </button>
        )}
        <div className="ml-auto flex gap-1" role="group" aria-label="Posição da imagem">
          {(["front", "back"] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={`chip ${side === s ? "chip-active" : ""}`}
              aria-pressed={side === s}
              onClick={() => onChange(image, s)}
            >
              {s === "front" ? "Frente" : "Verso"}
            </button>
          ))}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept={ALLOWED.join(",")}
        className="hidden"
        onChange={(e) => {
          void upload(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      {image ? (
        <img
          src={image}
          alt={side === "front" ? "Imagem da frente" : "Imagem do verso"}
          className="max-h-40 rounded"
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          Clique aqui e cole uma imagem (Ctrl+V) ou escolha um arquivo.
        </p>
      )}
    </div>
  );
}
