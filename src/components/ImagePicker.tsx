import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { MAX_QUESTION_IMAGE_CAPTION } from "@/lib/question-image-presentation";
import { uploadImage } from "@/lib/images";
import { summaryImageSource } from "@/lib/summary-image-source";

/** Attach images by file, paste (Ctrl+V) or link. */
export function ImagePicker({
  images,
  onChange,
  captions,
  onCaptionsChange,
}: {
  images: string[];
  onChange: (i: string[]) => void;
  captions?: readonly string[];
  onCaptionsChange?: (captions: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const linkId = useId();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");

  function addLink() {
    if (busy || !link.trim()) return;
    const source = summaryImageSource(link);
    if (!source?.startsWith("https://")) {
      setLinkError("Use um link HTTPS direto e público da imagem.");
      return;
    }
    if (images.includes(source) || images.includes(link.trim())) {
      setLinkError("Essa imagem já foi adicionada.");
      return;
    }
    onChange([...images, source]);
    setLink("");
    setLinkError("");
  }

  async function add(files: Blob[]) {
    if (busy || !files.length) return;
    setBusy(true);
    try {
      const urls = await Promise.all(files.map(uploadImage));
      onChange([...images, ...urls]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao enviar imagem");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="space-y-2 rounded border border-dashed border-border p-3"
      onPaste={(e) => {
        const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
        if (files.length) {
          e.preventDefault();
          void add(files);
        }
      }}
    >
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((src, i) => (
            <div key={src + i} className="flex min-w-0 flex-col gap-1">
              <div className="relative w-fit">
                <ImagePreview src={src} number={i + 1} />
                <button
                  type="button"
                  aria-label={`Remover imagem ${i + 1}`}
                  disabled={busy}
                  className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
                  onClick={() => {
                    onCaptionsChange?.(
                      images.map((_, j) => captions?.[j] ?? "").filter((_, j) => j !== i),
                    );
                    onChange(images.filter((_, j) => j !== i));
                  }}
                >
                  ×
                </button>
              </div>
              {onCaptionsChange && (
                <label className="grid gap-1 text-sm">
                  Legenda da imagem {i + 1}
                  <input
                    aria-label={`Legenda da imagem ${i + 1}`}
                    placeholder="Descreva a imagem sem indicar a resposta"
                    maxLength={MAX_QUESTION_IMAGE_CAPTION}
                    className="tag-input min-h-11 w-48 max-w-full"
                    value={captions?.[i] ?? ""}
                    onChange={(event) => {
                      const next = event.target.value;
                      onCaptionsChange(
                        images.map((_, j) => (j === i ? next : (captions?.[j] ?? ""))),
                      );
                    }}
                  />
                </label>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="chip"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Enviando…" : "Anexar imagem"}
        </button>
        <span className="text-xs text-muted-foreground">ou cole uma imagem com Ctrl+V</span>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={linkId} className="block text-xs font-medium text-foreground">
          Link da imagem
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={linkId}
            type="url"
            className="tag-input min-h-11 min-w-0 flex-1 basis-48"
            autoComplete="off"
            disabled={busy}
            aria-describedby={`${linkId}-hint${linkError ? ` ${linkId}-error` : ""}`}
            aria-invalid={!!linkError}
            value={link}
            placeholder="https://…"
            onChange={(event) => {
              setLink(event.target.value);
              setLinkError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                addLink();
              }
            }}
          />
          <button
            type="button"
            className="chip min-h-11"
            disabled={busy || !link.trim()}
            onClick={addLink}
          >
            Adicionar por link
          </button>
        </div>
        <p id={`${linkId}-hint`} className="text-xs text-muted-foreground">
          Cole o endereço direto da imagem, não o da página. Se o endereço sair do ar, a imagem
          também deixa de aparecer aqui.
        </p>
        {linkError && (
          <p id={`${linkId}-error`} role="alert" className="text-xs text-destructive">
            {linkError}
          </p>
        )}
      </div>
    </div>
  );
}

function ImagePreview({ src, number }: { src: string; number: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        role="status"
        className="flex h-20 w-28 items-center rounded border border-border p-2 text-xs text-muted-foreground"
      >
        A imagem {number} não carregou. Confira o link.
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={`Imagem ${number}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-20 w-20 rounded object-cover"
    />
  );
}
