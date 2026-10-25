import { useRef, useState } from "react";
import { toast } from "sonner";
import { uploadImage } from "@/lib/images";

/** Attach images by file, paste (Ctrl+V) or link. */
export function ImagePicker({ images, onChange }: { images: string[]; onChange: (i: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");

  async function add(files: Blob[]) {
    if (!files.length) return;
    setBusy(true);
    try {
      const urls = await Promise.all(files.map(uploadImage));
      onChange([...images, ...urls]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao enviar imagem");
    } finally { setBusy(false); }
  }

  return (
    <div
      className="space-y-2 rounded border border-dashed border-border p-3"
      onPaste={(e) => {
        const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
        if (files.length) { e.preventDefault(); void add(files); }
      }}
    >
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((src, i) => (
            <div key={src + i} className="relative">
              <img src={src} alt={`Imagem ${i + 1}`} className="h-20 w-20 rounded object-cover" />
              <button type="button" aria-label="Remover imagem" className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground" onClick={() => onChange(images.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <button type="button" className="chip" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Anexar imagem"}</button>
        <input className="tag-input flex-1" value={link} placeholder="ou cole aqui (Ctrl+V) / link https://…" onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && /^https?:/.test(link.trim())) { e.preventDefault(); onChange([...images, link.trim()]); setLink(""); } }} />
      </div>
    </div>
  );
}
