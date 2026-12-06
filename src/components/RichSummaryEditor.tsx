import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import { TextSelection, type SelectionBookmark } from "@tiptap/pm/state";
import { Bold, Italic, Underline as UnderlineIcon, Strikethrough, Highlighter, AlignLeft, AlignCenter, AlignRight, List, ListOrdered, ListTodo, Quote, Code, Minus, ImagePlus, Undo2, Redo2, Table2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { uploadImage } from "@/lib/images";
import { toSummaryHtml } from "@/lib/summary-content";
import type { PdfTextPage } from "@/lib/pdf";

export type RichSummaryEditorHandle = { appendPdfPages: (pages: PdfTextPage[]) => boolean };
type Props = {
  content: string;
  onChange: (html: string) => void;
  onUploading: (uploading: boolean) => void;
  ref?: Ref<RichSummaryEditorHandle>;
  compactToolbar?: boolean;
};
type Tool = { label: string; icon: LucideIcon; command: (editor: Editor) => void; active?: string | Record<string, string>; disabled?: (editor: Editor) => boolean };
const tools: Tool[] = [
  { label: "Negrito", icon: Bold, command: (e) => { e.chain().focus().toggleBold().run(); }, active: "bold" },
  { label: "Itálico", icon: Italic, command: (e) => { e.chain().focus().toggleItalic().run(); }, active: "italic" },
  { label: "Sublinhado", icon: UnderlineIcon, command: (e) => { e.chain().focus().toggleUnderline().run(); }, active: "underline" },
  { label: "Tachado", icon: Strikethrough, command: (e) => { e.chain().focus().toggleStrike().run(); }, active: "strike" },
  { label: "Marca-texto", icon: Highlighter, command: (e) => { e.chain().focus().toggleHighlight().run(); }, active: "highlight" },
  { label: "Alinhar à esquerda", icon: AlignLeft, command: (e) => { e.chain().focus().setTextAlign("left").run(); }, active: { textAlign: "left" } },
  { label: "Centralizar", icon: AlignCenter, command: (e) => { e.chain().focus().setTextAlign("center").run(); }, active: { textAlign: "center" } },
  { label: "Alinhar à direita", icon: AlignRight, command: (e) => { e.chain().focus().setTextAlign("right").run(); }, active: { textAlign: "right" } },
  { label: "Lista com marcadores", icon: List, command: (e) => { e.chain().focus().toggleBulletList().run(); }, active: "bulletList" },
  { label: "Lista numerada", icon: ListOrdered, command: (e) => { e.chain().focus().toggleOrderedList().run(); }, active: "orderedList" },
  { label: "Lista de tarefas", icon: ListTodo, command: (e) => { e.chain().focus().toggleTaskList().run(); }, active: "taskList" },
  { label: "Citação", icon: Quote, command: (e) => { e.chain().focus().toggleBlockquote().run(); }, active: "blockquote" },
  { label: "Bloco de código", icon: Code, command: (e) => { e.chain().focus().toggleCodeBlock().run(); }, active: "codeBlock" },
  { label: "Divisor", icon: Minus, command: (e) => { e.chain().focus().setHorizontalRule().run(); } },
  { label: "Desfazer", icon: Undo2, command: (e) => { e.chain().focus().undo().run(); }, disabled: (e) => !e.can().undo() },
  { label: "Refazer", icon: Redo2, command: (e) => { e.chain().focus().redo().run(); }, disabled: (e) => !e.can().redo() },
];

export function RichSummaryEditor({ content, onChange, onUploading, ref, compactToolbar }: Props) {
  const editorRef = useRef<Editor | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef(onChange);
  const uploadingRef = useRef(onUploading);
  changeRef.current = onChange;
  uploadingRef.current = onUploading;
  const jobs = useRef(new Set<{ bookmark: SelectionBookmark }>());
  const initialContent = useRef(toSummaryHtml(content));

  async function insertImages(files: File[], position?: number) {
    const instance = editorRef.current;
    if (!instance || instance.isDestroyed) return;
    const images = files.filter((f) => /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(f.type));
    if (!images.length) { toast.error("Escolha uma imagem PNG, JPG, WebP, GIF, AVIF ou BMP."); return; }
    const selection = position === undefined ? instance.state.selection : TextSelection.near(instance.state.doc.resolve(position));
    const job = { bookmark: selection.getBookmark() };
    jobs.current.add(job);
    uploadingRef.current(true);
    try {
      for (const file of images) {
        const src = await uploadImage(file);
        if (instance.isDestroyed) return;
        const node = instance.schema.nodes["image"];
        if (!node) return;
        const tr = instance.state.tr.setSelection(job.bookmark.resolve(instance.state.doc));
        instance.view.dispatch(tr.replaceSelectionWith(node.create({ src, alt: file.name })).scrollIntoView());
      }
    } catch { toast.error("Não foi possível inserir a imagem. Tente novamente."); }
    finally {
      jobs.current.delete(job);
      if (!instance.isDestroyed) uploadingRef.current(jobs.current.size > 0);
    }
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Underline, Highlight, Link.configure({ openOnClick: false }), TextAlign.configure({ types: ["heading", "paragraph"] }), TaskList, TaskItem.configure({ nested: true }), Table.configure({ resizable: true }), TableRow, TableHeader, TableCell, Image, Placeholder.configure({ placeholder: "Escreva seu resumo…" })],
    content: initialContent.current,
    editorProps: {
      attributes: { "aria-label": "Conteúdo do resumo", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!files.some((f) => f.type.startsWith("image/"))) return false;
        event.preventDefault(); void insertImages(files); return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.some((f) => f.type.startsWith("image/"))) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertImages(files, pos); return true;
      },
    },
    onUpdate: ({ editor: instance }) => changeRef.current(instance.getHTML()),
    onTransaction: ({ transaction }) => { for (const job of jobs.current) job.bookmark = job.bookmark.map(transaction.mapping); },
  });
  editorRef.current = editor;
  useImperativeHandle(ref, () => ({
    appendPdfPages(pages) {
      if (!editor || editor.isDestroyed) return false;
      const blocks: JSONContent[] = pages.flatMap(({ number, text }) => [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: `Página ${number}` }] },
        ...text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => ({
          type: "paragraph",
          content: [{ type: "text", text: line }],
        })),
      ]);
      if (blocks.length === 0) return false;
      return editor.commands.insertContentAt(editor.isEmpty ? { from: 0, to: editor.state.doc.content.size } : editor.state.doc.content.size, blocks, { updateSelection: false });
    },
  }), [editor]);
  useEffect(() => () => { jobs.current.clear(); }, []);
  if (!editor) return <p className="p-4 text-muted-foreground">Carregando editor…</p>;
  const overlayClass = compactToolbar ? "z-[92]" : undefined;
  const heading = ([1, 2, 3] as const).find((level) => editor.isActive("heading", { level }));
  return (
    <div className="tiptap-editor min-w-0 rounded border border-border bg-background">
      <TooltipProvider delayDuration={300}>
        <div
          className={`summary-toolbar sticky z-30 flex max-w-full items-center gap-1 overflow-x-auto border-b border-border bg-card p-1 sm:flex-wrap sm:overflow-visible ${compactToolbar ? "top-0" : "top-[var(--topbar-h)]"}`}
          role="toolbar"
          aria-label="Formatação do resumo"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Inserir imagem"
                onClick={() => fileRef.current?.click()}
              >
                <ImagePlus />
              </Button>
            </TooltipTrigger>
            <TooltipContent className={overlayClass}>Inserir imagem</TooltipContent>
          </Tooltip>
          <Select value={heading ? String(heading) : "p"} onValueChange={(v) => { if (v === "p") editor.chain().focus().setParagraph().run(); else if (v === "1" || v === "2" || v === "3") editor.chain().focus().toggleHeading({ level: Number(v) as 1 | 2 | 3 }).run(); }}>
            <SelectTrigger className="h-11 w-32 shrink-0" aria-label="Estilo do texto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={overlayClass}><SelectItem value="p">Parágrafo</SelectItem><SelectItem value="1">Título 1</SelectItem><SelectItem value="2">Título 2</SelectItem><SelectItem value="3">Título 3</SelectItem></SelectContent>
          </Select>
          {tools.map((tool) => {
            const active = tool.active ? editor.isActive(tool.active) : false;
            return (
              <Tooltip key={tool.label}>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant={active ? "secondary" : "ghost"}
                    size="icon"
                    className="size-11 shrink-0"
                    aria-label={tool.label}
                    aria-pressed={active}
                    disabled={tool.disabled?.(editor) ?? false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => tool.command(editor)}
                  >
                    <tool.icon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className={overlayClass}>{tool.label}</TooltipContent>
              </Tooltip>
            );
          })}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Tabela"
              >
                <Table2 />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className={overlayClass}>
            <DropdownMenuItem onSelect={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Inserir tabela 3 × 3</DropdownMenuItem>
            <DropdownMenuItem disabled={!editor.isActive("table")} onSelect={() => editor.chain().focus().addRowAfter().run()}>Adicionar linha</DropdownMenuItem>
            <DropdownMenuItem disabled={!editor.isActive("table")} onSelect={() => editor.chain().focus().addColumnAfter().run()}>Adicionar coluna</DropdownMenuItem>
            <DropdownMenuItem disabled={!editor.isActive("table")} onSelect={() => editor.chain().focus().deleteRow().run()}>Excluir linha</DropdownMenuItem>
            <DropdownMenuItem disabled={!editor.isActive("table")} onSelect={() => editor.chain().focus().deleteColumn().run()}>Excluir coluna</DropdownMenuItem>
            <DropdownMenuItem disabled={!editor.isActive("table")} onSelect={() => editor.chain().focus().deleteTable().run()}>Excluir tabela</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>
        </div>
      </TooltipProvider>
      <input ref={fileRef} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" multiple onChange={(e) => { void insertImages(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <EditorContent editor={editor} />
    </div>
  );
}
