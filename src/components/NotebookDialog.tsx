import { isNativeShell } from "@/lib/platform";
import { NotebookCoverPicker } from "@/components/NotebookCoverPicker";
import { notebookCoverColors, notebookCoverThemes, notebookPresetUrl, readNotebookPreset, type CoverColor, type CoverPreset } from "@/lib/notebook-cover-presets";
import { useEffect, useRef, useState } from "react";
import { NotebookCover, NOTEBOOK_COVER_MAX_BYTES, NOTEBOOK_COVER_TYPES } from "@/components/NotebookCover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useNotebookActions, useNotebookCover, type NotebookCoverChange, type NotebookDetail } from "@/lib/notebooks";

type Props = {
  userId: string;
  mode: "create" | "edit" | "delete";
  notebook?: Pick<NotebookDetail, "id" | "name" | "isDefault" | "coverRevision">;
  onClose: () => void;
  onDelete?: () => void;
};

function readCover(file: File): Promise<NotebookCoverChange> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = typeof reader.result === "string" && reader.result.split(",")[1];
      if (base64) resolve({ mime: file.type, base64 });
      else reject(new Error("Não foi possível ler a imagem."));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    reader.readAsDataURL(file);
  });
}

async function loadPresetImage(preset: CoverPreset) {
  const response = await fetch(notebookPresetUrl(preset));
  if (!response.ok) throw new Error("Não foi possível carregar a capa. Tente novamente.");
  const image = await response.blob();
  const file = new File([image], "capa.webp", { type: "image/webp" });
  const change = await readCover(file);
  const received = change && readNotebookPreset(`data:${change.mime};base64,${change.base64}`);
  if (!change || !received || received.theme !== preset.theme || received.color !== preset.color) {
    throw new Error("Não foi possível carregar a capa. Tente novamente.");
  }
  return change;
}

export function NotebookDialog({ userId, mode, notebook, onClose, onDelete }: Props) {
  const actions = useNotebookActions(userId);
  const [name, setName] = useState(notebook?.name ?? "");
  const [cover, setCover] = useState<File | CoverPreset | null>();
  const [preview, setPreview] = useState<string>();
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const pasteField = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const deleting = mode === "delete";
  const revision = deleting ? null : notebook?.coverRevision ?? null;
  const existingCover = useNotebookCover(userId, notebook?.id ?? "", revision);
  const showLibrary = !isNativeShell && !notebook?.isDefault;
  const [browsingColor, setBrowsingColor] = useState<CoverColor>();
  const storedPreset = showLibrary && cover === undefined ? readNotebookPreset(existingCover.data) : null;
  const selectedPreset = cover && !(cover instanceof File) ? cover : storedPreset;
  const color = browsingColor ?? selectedPreset?.color ?? "vinho";
  const hasCover = cover === undefined ? !!revision : !!cover;
  const chooseCover = (file: File) => {
    if (!NOTEBOOK_COVER_TYPES.includes(file.type) || file.size === 0 || file.size > NOTEBOOK_COVER_MAX_BYTES) {
      setError("Escolha uma imagem PNG, JPEG ou WebP de até 2 MB.");
      return;
    }
    setError("");
    setPreview(undefined);
    setCover(file);
  };

  useEffect(() => {
    if (!(cover instanceof File)) return;
    const url = URL.createObjectURL(cover);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose(); }}>
      <DialogContent className={showLibrary && !deleting ? "max-w-[min(36rem,calc(100%-2rem))]" : "max-w-[min(28rem,calc(100%-2rem))]"} onPaste={event => {
        if (deleting || pending.current) return;
        const files = Array.from(event.clipboardData.files ?? []);
        const imageItems = Array.from(event.clipboardData.items ?? [])
          .filter(item => item.kind === "file" && item.type.startsWith("image/"));
        const imageFiles = [
          ...files.filter(file => file.type.startsWith("image/")),
          ...imageItems.flatMap(item => {
            const file = item.getAsFile();
            return file ? [file] : [];
          }),
        ];
        if (!imageFiles.length && event.target !== pasteField.current) return;
        event.preventDefault();
        const supported = imageFiles.find(file => NOTEBOOK_COVER_TYPES.includes(file.type));
        const file = supported ?? imageFiles[0];
        if (file) chooseCover(file);
        else setError("Copie uma imagem e cole neste campo.");
      }}>
        <DialogHeader>
          <DialogTitle>{deleting ? "Excluir caderno" : mode === "edit" ? "Editar caderno" : "Novo caderno"}</DialogTitle>
          <DialogDescription>
            {deleting ? `Excluir “${notebook?.name}” mantém as questões nos bancos.` : "Personalize seu caderno com uma capa opcional."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (pending.current) return;
          pending.current = true;
          setSaving(true);
          setError("");
          try {
            if (deleting && notebook) {
              await actions.remove(notebook.id);
              onDelete?.();
            } else {
              await actions.saveCard(notebook?.id ?? null, notebook?.isDefault ? null : name,
                cover instanceof File ? await readCover(cover) :
                  cover ? await loadPresetImage(cover) : cover);
            }
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Não foi possível salvar o caderno.");
          } finally {
            pending.current = false;
            setSaving(false);
          }
        }}>
          {!deleting && <fieldset disabled={saving} className="min-w-0 space-y-3">
            <label className="grid gap-1 text-sm">
              Nome do caderno
              <input className="field w-full" value={name} readOnly={notebook?.isDefault}
                onChange={event => { setName(event.target.value); setError(""); }} maxLength={60} required />
            </label>
            {showLibrary && <NotebookCoverPicker selected={selectedPreset} color={color}
              onChange={choice => { setCover(choice); setError(""); }}
              onColorChange={next => {
                setBrowsingColor(next);
                if (selectedPreset) setCover({ theme: selectedPreset.theme, color: next });
              }} />}
            {selectedPreset ? (
              <figure className="grid justify-items-center gap-2 rounded-lg border border-border p-2">
                <div className="w-28">
                  <NotebookCover src={null} variant="gallery" choice={selectedPreset} compact />
                </div>
                <figcaption className="text-sm">Prévia: {notebookCoverThemes[selectedPreset.theme]} · {notebookCoverColors[selectedPreset.color]}</figcaption>
              </figure>
            ) : <div className="overflow-hidden rounded-lg border border-border">
              <NotebookCover src={cover === undefined ? existingCover.data : cover ? preview : null}
                isDefault={notebook?.isDefault ?? false} />
            </div>}
            <label className="grid min-w-0 gap-1 text-sm">
              {showLibrary ? "Enviar imagem personalizada" : hasCover ? "Trocar capa" : "Adicionar capa"}
              <input type="file" accept={NOTEBOOK_COVER_TYPES.join(",")} aria-describedby="notebook-cover-help"
                className="field w-full min-w-0"
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) chooseCover(file);
                }} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm">
              Colar imagem
              <input ref={pasteField} type="text" value="" autoComplete="off" spellCheck={false}
                onChange={() => {}} placeholder="Ctrl+V, ⌘V ou use Colar"
                className="field w-full min-w-0" aria-describedby="notebook-cover-help" />
            </label>
            <p id="notebook-cover-help" className="text-xs text-muted-foreground">
              Você também pode colar a imagem em qualquer lugar desta janela. PNG, JPEG ou WebP de até 2 MB.
            </p>
            {cover instanceof File && <p role="status" className="text-xs text-muted-foreground">Imagem pronta para salvar.</p>}
            {hasCover && <Button type="button" variant="outline" className="min-h-11"
              onClick={() => { setCover(null); setError(""); }}>Remover capa</Button>}
          </fieldset>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={saving} onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant={deleting ? "destructive" : "default"} className="min-h-11" disabled={saving}>
              {saving ? "Salvando…" : deleting ? "Excluir caderno" : mode === "create" ? "Criar caderno" : "Salvar alterações"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
