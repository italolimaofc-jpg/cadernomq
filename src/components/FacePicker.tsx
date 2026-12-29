import { toast } from "sonner";
import { isFlashcardImage } from "@/lib/flashcard-image";
import { useState } from "react";

export function FacePicker({
  label,
  value,
  change,
}: {
  label: string;
  value: string[];
  change: (next: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function add(files: File[]) {
    setBusy(true);
    try {
      if (files.length + value.length > 12) throw Error("Até 12 imagens por lado.");
      const next = [...value];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) throw Error("Até 10 MB por imagem.");
        const src = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(Error("Falha na leitura"));
          r.readAsDataURL(file);
        });
        if (!isFlashcardImage(src)) throw Error("Use PNG, JPEG ou WebP válido.");
        await (await import("@/lib/flashcard-zip")).validateDecode(src, file.name);
        next.push(src);
      }
      change(next);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function move(i: number, j: number) {
    const next = value.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    change(next);
  }
  return (
    <fieldset
      disabled={busy}
      className="space-y-2 rounded border border-border p-3"
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          void add([...e.clipboardData.files]);
        }
      }}
    >
      <legend>{label}</legend>
      {value.map((src, i) => (
        <div key={i} className="flex items-center gap-2">
          <img src={src} alt={label + " " + (i + 1)} className="max-h-24 w-1/3 object-contain" />
          <button type="button" className="chip" disabled={!i} onClick={() => move(i, i - 1)}>
            Subir
          </button>
          <button
            type="button"
            className="chip"
            disabled={i === value.length - 1}
            onClick={() => move(i, i + 1)}
          >
            Descer
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => change(value.filter((_, j) => j !== i))}
          >
            Remover
          </button>
        </div>
      ))}
      <input
        aria-label={label}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </fieldset>
  );
}
