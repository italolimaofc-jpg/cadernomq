import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  decodeStudyIcons,
  defaultStudyIcon,
  STUDY_ICONS,
  STUDY_ICON_GROUPS,
  studyIconStorageKey,
  studyIconTargetKey,
  type StudyIconId,
  type StudyIconTarget,
} from "@/lib/study-icons";

export function useStudyIcons(owner: string | null) {
  const key = owner ? studyIconStorageKey(owner) : null;
  const [state, setState] = useState<{
    key: string;
    values: ReturnType<typeof decodeStudyIcons>;
  } | null>(null);

  useEffect(() => {
    if (!key) return;
    function read() {
      try {
        setState({ key: key!, values: decodeStudyIcons(localStorage.getItem(key!)) });
      } catch {
        setState(null);
      }
    }
    read();
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) read();
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const explicit = useCallback((target: StudyIconTarget) => {
    const values = state?.key === key ? state.values : null;
    return values?.[studyIconTargetKey(target)];
  }, [state, key]);

  function resolve(target: StudyIconTarget) {
    return explicit(target) ?? defaultStudyIcon(target);
  }

  function update(target: StudyIconTarget, id: StudyIconId | null) {
    if (!key) return false;
    try {
      const values = decodeStudyIcons(localStorage.getItem(key));
      const item = studyIconTargetKey(target);
      if (id === null) delete values[item];
      else values[item] = id;
      localStorage.setItem(key, JSON.stringify(values));
      setState({ key, values });
      return true;
    } catch {
      toast.error("Não foi possível guardar o ícone neste navegador.");
      return false;
    }
  }

  return { resolve, explicit, update };
}

function StudyIconVisual({ id, className }: { id: StudyIconId; className?: string }) {
  const item = STUDY_ICONS[id];
  if ("image" in item) return <img src={item.image} alt="" aria-hidden="true" decoding="async" loading="lazy" className={cn("size-8 shrink-0 object-contain", className)} />;
  const { Icon } = item;
  return <Icon className={cn("size-5 shrink-0", className)} aria-hidden="true" />;
}
export function StudyIconBadge({ id, className }: { id: StudyIconId; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-study-icon={id}
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-primary-text", className)}
    >
      <StudyIconVisual id={id} />
    </span>
  );
}

export function StudyIconEditButton({
  icon,
  label,
  onEdit,
  className,
  badgeClassName,
  disabled,
}: {
  icon: StudyIconId;
  label: string;
  onEdit: (trigger: HTMLButtonElement) => void;
  className?: string;
  badgeClassName?: string;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn("group/icon relative z-10 size-11 shrink-0 p-0 [@media(pointer:coarse)]:ring-1 [@media(pointer:coarse)]:ring-border", className)}
      title="Alterar ícone"
      aria-label={label}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(event) => onEdit(event.currentTarget)}
    >
      <StudyIconBadge id={icon} className={badgeClassName ?? ""} />
      <Pencil
        aria-hidden="true"
        className="absolute -right-1 -bottom-1 hidden rounded-full bg-card p-0.5 text-primary-text group-hover/icon:block group-focus-visible/icon:block group-active/icon:block"
      />
    </Button>
  );
}

export function StudyIconPicker({
  target,
  current,
  ownIcon,
  inheritedIcon,
  onSave,
  onClose,
}: {
  target: StudyIconTarget;
  current: StudyIconId;
  /** null is meaningful: no override, even if current is an inherited nondefault icon. */
  ownIcon?: StudyIconId | null | undefined;
  inheritedIcon?: StudyIconId | undefined;
  onSave: (id: StudyIconId | null) => boolean;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<StudyIconId | null>(
    ownIcon !== undefined ? ownIcon : current === defaultStudyIcon(target) ? null : current,
  );
  const [query, setQuery] = useState("");
  const normalizedQuery = query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const visibleIcons = (Object.keys(STUDY_ICONS) as StudyIconId[]).filter((id) =>
    STUDY_ICONS[id].label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().includes(normalizedQuery),
  );
  const chosen = selected ?? inheritedIcon ?? defaultStudyIcon(target);
  const label = "kitId" in target || "deckId" in target || "notebookId" in target || "folderPath" in target ? target.title : (target.subject ?? target.area);
  const kind = "kitId" in target ? "do kit" : "deckId" in target ? "do baralho" : "notebookId" in target ? "do caderno" : "folderPath" in target ? "da pasta" : target.subject ? "do assunto" : "da área";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-xl flex-col gap-3 overflow-hidden p-4 sm:p-6">
        <DialogHeader className="shrink-0">
          <DialogTitle>Ícone {kind}</DialogTitle>
          <DialogDescription className="break-words">
            Escolha um ícone para {label}. A preferência fica salva neste navegador.
            {ownIcon !== undefined && " Sem escolha própria, será usado o ícone do baralho ou pasta mãe, quando houver."}
          </DialogDescription>
        </DialogHeader>
        <div
          className="flex min-w-0 shrink-0 items-center gap-2 rounded-xl border border-border bg-card p-3"
          aria-live="polite"
        >
          <StudyIconBadge id={chosen} />
          <span className="min-w-0 break-words font-display text-lg font-semibold">{label}</span>
          <span className="sr-only">{STUDY_ICONS[chosen].label}</span>
        </div>
        <label className="grid shrink-0 gap-1 text-xs text-muted-foreground">
          Buscar ícone
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Ex.: coração, pulmões, hospital"
            className="field w-full"
            aria-label="Buscar ícone"
          />
        </label>
        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1" aria-label="Ícones disponíveis">
          {visibleIcons.length === 0 && <p role="status" className="text-sm text-muted-foreground">Nenhum ícone encontrado.</p>}
          {STUDY_ICON_GROUPS.map(({name, ids}) => {
            const matching = ids.filter((id) => visibleIcons.includes(id));
            if (!matching.length) return null;
            return (
              <section key={name} role="group" aria-label={name}>
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">{name}</h3>
                <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                {matching.map((id) => {
            const { label } = STUDY_ICONS[id];
            return (
              <Button
                key={id}
                type="button"
                variant="outline"
                aria-pressed={chosen === id}
                onClick={() => setSelected(id)}
                className={cn(
                  "h-auto min-h-11 justify-start whitespace-normal p-2 text-left text-xs",
                  chosen === id && "border-ring bg-brand-wine",
                )}
              >
                <StudyIconVisual id={id} className="text-primary-text" />
                {label}
              </Button>
            );
                })}
                </div>
              </section>
            );
          })}
        </div>
        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-border pt-3 sm:space-x-0">
          <Button type="button" variant="outline" onClick={() => setSelected(null)}>
            {inheritedIcon ? "Voltar a herdar" : "Restaurar padrão"}
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (onSave(selected)) onClose();
            }}
          >
            Salvar ícone
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
