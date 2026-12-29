import { useRef, useState } from "react";
import { toast } from "sonner";
import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { Button } from "@/components/ui/button";
import {
  MATERIAL_LINK_REQUIRED,
  resolveMaterialLink,
  sameMaterialLink,
  type MaterialLink,
} from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";

export function StudyDeckEditor({
  deck,
  onSave,
  onCancel,
}: {
  deck: MaterialLink & { name: string; description: string | null };
  onSave: (next: MaterialLink & { name: string; description: string | null }) => Promise<void>;
  onCancel: () => void;
}) {
  const catalog = useStudyMaterialCatalog();
  const [name, setName] = useState(deck.name);
  const [description, setDescription] = useState(deck.description ?? "");
  const [value, setValue] = useState<MaterialLink>({ area: deck.area, subject: deck.subject });
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);

  async function save() {
    if (locked.current) return;
    if (!name.trim()) {
      toast.error("Dê um nome ao baralho.");
      return;
    }
    const link =
      resolveMaterialLink(value, catalog.facets, catalog.taxonomy) ?? (sameMaterialLink(value, deck) ? value : null);
    if (!link) {
      toast.error(MATERIAL_LINK_REQUIRED);
      return;
    }
    locked.current = true;
    setSaving(true);
    try {
      await onSave({ name: name.trim(), description: description.trim() || null, ...link });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar o vínculo.");
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="paper-card space-y-3 p-4 sm:p-6">
      <h2 className="study-section-title">Editar baralho</h2>
      <label className="block text-sm">
        Nome{" "}
        <input
          className="field"
          disabled={saving}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="block text-sm">
        Descrição{" "}
        <input
          className="field"
          disabled={saving}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <StudyMaterialLinkFields
        value={value}
        onChange={setValue}
        catalog={catalog}
        disabled={saving}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={saving} onClick={() => void save()}>
          {saving ? "Salvando…" : "Salvar alterações"}
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
