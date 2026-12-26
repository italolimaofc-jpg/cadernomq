import { useState, type RefObject } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
export function ConfirmAction({
  label,
  scope,
  action,
  presentation = "default",
  controlledOpen,
  onControlledOpenChange,
  returnFocus,
}: {
  label: string;
  scope: string;
  action: () => Promise<unknown>;
  presentation?: "default" | "admin" | "admin-delete";
  controlledOpen?: boolean;
  onControlledOpenChange?: (open: boolean) => void;
  returnFocus?: RefObject<HTMLButtonElement | null>;
}) {
  const [localOpen, setLocalOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onControlledOpenChange ?? setLocalOpen;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next);
          setError(false);
        }
      }}
    >
      {controlledOpen === undefined && <AlertDialogTrigger
        className={presentation !== "default" ? "public-admin-reset" : "quiet-action underline"}
      >
        {presentation === "admin" && <RotateCcw className="size-4" aria-hidden="true" />}
        {presentation === "admin-delete" && <Trash2 className="size-4" aria-hidden="true" />}
        {label}
      </AlertDialogTrigger>}
      <AlertDialogContent onCloseAutoFocus={returnFocus ? (event) => { event.preventDefault(); returnFocus.current?.focus(); } : undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}?</AlertDialogTitle>
          <AlertDialogDescription>{scope} Esta ação não pode ser desfeita.</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert">
            Não foi possível concluir a operação. Confira os dados antes de tentar novamente.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(false);
              try {
                await action();
                setOpen(false);
              } catch {
                setError(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Aguarde…" : "Confirmar"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
