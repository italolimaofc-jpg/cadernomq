import { useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  AREA_ONLY_SUBJECT,
  isUnlinked,
  materialLinkCatalog,
  resolveMaterialLink,
  UNDECIDED,
  UNLINKED,
  type MaterialLink,
} from "@/lib/study-material-link";
import type { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";

type Props = {
  value: MaterialLink;
  onChange: (value: MaterialLink) => void;
  catalog: ReturnType<typeof useStudyMaterialCatalog>;
  disabled?: boolean;
};

const alphabetically = (a: string, b: string) => a.localeCompare(b, "pt-BR");

export function StudyMaterialLinkFields({ value, onChange, catalog, disabled = false }: Props) {
  const [confirming, setConfirming] = useState(false);
  const options = useMemo(() => materialLinkCatalog(catalog.facets), [catalog.facets]);
  const unlinked = isUnlinked(value);
  const selected = resolveMaterialLink(value, catalog.facets) ?? value;
  const topics = [...(options.get(selected.area) ?? [])].sort(alphabetically);
  const legacy =
    !!value.area && !unlinked && !catalog.pending && !resolveMaterialLink(value, catalog.facets);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <legend className="text-sm font-medium">Vínculo na Área de Estudo</legend>
      {unlinked ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            Sem vínculo com questões, flashcards e resumos por tema.
          </p>
          <Button type="button" variant="outline" onClick={() => onChange(UNDECIDED)}>
            Escolher área ou assunto
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Escolha uma área para reunir questões, flashcards e resumos na Área de Estudo. Se
            preferir, selecione também um assunto.
          </p>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm text-muted-foreground">
              <span>Área</span>
              <select
                className="field block min-h-11"
                value={selected.area}
                disabled={catalog.pending}
                onChange={(event) =>
                  onChange(
                    event.target.value
                      ? { area: event.target.value, subject: AREA_ONLY_SUBJECT }
                      : UNDECIDED,
                  )
                }
              >
                <option value="">
                  {catalog.pending ? "Carregando áreas…" : "Selecione uma área"}
                </option>
                {selected.area && !options.has(selected.area) && (
                  <option value={selected.area} disabled>
                    {selected.area}
                  </option>
                )}
                {[...options.keys()].sort(alphabetically).map((area) => (
                  <option key={area}>{area}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm text-muted-foreground">
              <span>Assunto (opcional)</span>
              <select
                className="field block min-h-11"
                value={selected.subject || AREA_ONLY_SUBJECT}
                disabled={catalog.pending || !options.has(selected.area)}
                onChange={(event) => onChange({ area: selected.area, subject: event.target.value })}
              >
                <option value={AREA_ONLY_SUBJECT}>Somente a área</option>
                {selected.subject &&
                  selected.subject !== AREA_ONLY_SUBJECT &&
                  !topics.includes(selected.subject) && (
                    <option value={selected.subject} disabled>
                      {selected.subject}
                    </option>
                  )}
                {topics.map((subject) => (
                  <option key={subject}>{subject}</option>
                ))}
              </select>
            </label>
          </div>
          {legacy && (
            <p className="text-xs text-muted-foreground">
              O nome antigo não consta no catálogo atual. Selecione uma área ou assunto válido para
              atualizar o vínculo.
            </p>
          )}
          {catalog.partial && (
            <p role="status" className="text-sm text-muted-foreground">
              Não foi possível carregar todas as opções.{" "}
              <Button type="button" size="sm" variant="link" onClick={catalog.retry}>
                Tentar novamente
              </Button>
            </p>
          )}
          <AlertDialog open={confirming} onOpenChange={setConfirming}>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline">
                Não vincular a área ou assunto
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent overlayClassName="z-[92]" className="z-[93]">
              <AlertDialogHeader className="text-left">
                <AlertDialogTitle className="flex items-center gap-3">
                  <span
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning ring-1 ring-inset ring-warning/25"
                    aria-hidden="true"
                  >
                    <TriangleAlert className="size-5" />
                  </span>
                  Atenção: material sem vínculo
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Na Área de Estudo, este material ficará em “Sem vínculo”. Ele não ficará associado{" "}
                  <strong className="font-medium text-foreground">
                    às questões, aos flashcards nem aos resumos
                  </strong>{" "}
                  de uma área ou assunto. Você pode criar esse vínculo depois, ao editar o material.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction onClick={() => onChange(UNLINKED)}>
                  Continuar sem vínculo
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </fieldset>
  );
}
