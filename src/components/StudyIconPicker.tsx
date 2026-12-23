import { useEffect, useState } from "react";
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

  function resolve(target: StudyIconTarget) {
    const values = state?.key === key ? state.values : null;
    return values?.[studyIconTargetKey(target)] ?? defaultStudyIcon(target);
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

  return { resolve, update };
}

export function StudyIconBadge({ id, className }: { id: StudyIconId; className?: string }) {
  const { Icon } = STUDY_ICONS[id];
  return (
    <span
      aria-hidden="true"
      data-study-icon={id}
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-primary-text", className)}
    >
      <Icon className="size-5" />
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
  onSave,
  onClose,
}: {
  target: StudyIconTarget;
  current: StudyIconId;
  onSave: (id: StudyIconId | null) => boolean;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<StudyIconId | null>(
    current === defaultStudyIcon(target) ? null : current,
  );
  const chosen = selected ?? defaultStudyIcon(target);
  const label = "kitId" in target || "deckId" in target ? target.title : (target.subject ?? target.area);
  const kind = "kitId" in target ? "do kit" : "deckId" in target ? "do baralho" : target.subject ? "do assunto" : "da área";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Ícone {kind}</DialogTitle>
          <DialogDescription className="break-words">
            Escolha um ícone para {label}. A preferência fica salva neste navegador.
          </DialogDescription>
        </DialogHeader>
        <div
          className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-card p-3"
          aria-live="polite"
        >
          <StudyIconBadge id={chosen} />
          <span className="min-w-0 break-words font-display text-lg font-semibold">{label}</span>
          <span className="sr-only">{STUDY_ICONS[chosen].label}</span>
        </div>
        <div
          role="group"
          aria-label="Ícones disponíveis"
          className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {(Object.keys(STUDY_ICONS) as StudyIconId[]).map((id) => {
            const { Icon, label } = STUDY_ICONS[id];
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
                <Icon aria-hidden="true" />
                {label}
              </Button>
            );
          })}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setSelected(null)}>
            Restaurar padrão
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
