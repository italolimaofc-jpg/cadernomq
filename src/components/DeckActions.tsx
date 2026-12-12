import type { ReactNode } from "react";
import { Copy, Download, Ellipsis, FileDown, Globe, LoaderCircle, Lock, Pencil, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type DeckActionsProps = {
  study: ReactNode;
  downloading: boolean;
  downloadFailed: boolean;
  canDownload: boolean;
  editing: boolean;
  isPublic: boolean;
  onDownload: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onTogglePublic: () => void;
  onExport: () => void;
  onDelete: () => void;
};

const secondary = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 sm:px-3";
const item = "min-h-11 cursor-pointer px-3";

export function DeckActions({ study, downloading, downloadFailed, canDownload, editing, isPublic, onDownload, onEdit, onDuplicate, onTogglePublic, onExport, onDelete }: DeckActionsProps) {
  const StateIcon = downloading ? LoaderCircle : Download;
  const VisibilityIcon = isPublic ? Lock : Globe;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="Ações do baralho">
      {study}
      <button type="button" className={secondary} disabled={downloading || !canDownload}
        aria-busy={downloading} onClick={onDownload}>
        <StateIcon className={downloading ? "size-4 shrink-0 motion-safe:animate-spin" : "size-4 shrink-0 text-primary-text"} aria-hidden="true" />
        <span>{downloading ? "Baixando…" : downloadFailed ? "Tentar novamente" : "Baixar offline"}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="Mais ações do baralho" className={secondary + " min-w-11"}>
            <Ellipsis className="size-5" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="w-60 max-w-[calc(100vw-1.5rem)] rounded-xl">
          <DropdownMenuItem className={item} onSelect={onEdit}><Pencil aria-hidden="true" /> {editing ? "Fechar edição" : "Editar baralho"}</DropdownMenuItem>
          <DropdownMenuItem className={item} onSelect={onDuplicate}><Copy aria-hidden="true" /> Duplicar</DropdownMenuItem>
          <DropdownMenuItem className={item} onSelect={onTogglePublic}><VisibilityIcon aria-hidden="true" /> {isPublic ? "Tornar privado" : "Publicar na Comunidade"}</DropdownMenuItem>
          <DropdownMenuItem className={item} onSelect={onExport}><FileDown aria-hidden="true" /> Exportar JSON</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className={item + " text-destructive focus:text-destructive"} onSelect={onDelete}><Trash2 aria-hidden="true" /> Excluir baralho</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
