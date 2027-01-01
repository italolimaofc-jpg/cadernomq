import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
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
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import { TextSelection, type Selection, type SelectionBookmark } from "@tiptap/pm/state";
import { AlignJustify, Bold, Italic, Underline as UnderlineIcon, Strikethrough, Highlighter, AlignLeft, AlignCenter, AlignRight, List, ListOrdered, ListTodo, Quote, Code, Minus, ImagePlus, Link2, Undo2, Redo2, Table2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { uploadImage } from "@/lib/images";
import { summaryImageUrl, toSummaryHtml } from "@/lib/summary-content";
import { SummaryImage } from "@/lib/summary-image-node";
import { SummaryImageRow } from "@/lib/summary-image-row";
import { summaryImageSource } from "@/lib/summary-image-source";
import { SummaryImageGallery } from "./SummaryImageGallery";
import { SummarySlashMenu } from "./SummarySlashMenu";
import { SummarySelectionCard } from "./SummarySelectionCard";
import { applySummaryBlockCommand, getSummarySlashMatch, SummaryCallout, summarySlashOptions, type SummarySlashId, type SummarySlashMatch } from "@/lib/summary-slash";
import type { PdfTextPage } from "@/lib/pdf";

export type RichSummaryEditorHandle = { appendPdfPages: (pages: PdfTextPage[]) => boolean };
type Props = {
  content: string;
  onChange: (html: string) => void;
  onUploading: (uploading: boolean) => void;
  onSaveShortcut?: () => void;
  ref?: Ref<RichSummaryEditorHandle>;
  compactToolbar?: boolean;
  onShowOutline?: () => void;
  area?: string;
  subject?: string;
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
  { label: "Justificar", icon: AlignJustify, command: (e) => { e.chain().focus().setTextAlign("justify").run(); }, active: { textAlign: "justify" } },
  { label: "Lista com marcadores", icon: List, command: (e) => { e.chain().focus().toggleBulletList().run(); }, active: "bulletList" },
  { label: "Lista numerada", icon: ListOrdered, command: (e) => { e.chain().focus().toggleOrderedList().run(); }, active: "orderedList" },
  { label: "Lista de tarefas", icon: ListTodo, command: (e) => { e.chain().focus().toggleTaskList().run(); }, active: "taskList" },
  { label: "Citação", icon: Quote, command: (e) => { e.chain().focus().toggleBlockquote().run(); }, active: "blockquote" },
  { label: "Bloco de código", icon: Code, command: (e) => { e.chain().focus().toggleCodeBlock().run(); }, active: "codeBlock" },
  { label: "Divisor", icon: Minus, command: (e) => { e.chain().focus().setHorizontalRule().run(); } },
  { label: "Desfazer", icon: Undo2, command: (e) => { e.chain().focus().undo().run(); }, disabled: (e) => !e.can().undo() },
  { label: "Refazer", icon: Redo2, command: (e) => { e.chain().focus().redo().run(); }, disabled: (e) => !e.can().redo() },
];

const quickTools = tools.filter(tool => [Undo2, Bold, Highlighter].includes(tool.icon));
const otherTools = tools.filter(tool => !quickTools.includes(tool));

function sameSlash(a: SummarySlashMatch | null | undefined, b: SummarySlashMatch | null | undefined) {
  return !!a && !!b && a.from === b.from && a.to === b.to && a.text === b.text;
}

export function RichSummaryEditor({ content, onChange, onUploading, onSaveShortcut, ref, compactToolbar, onShowOutline, area = "", subject = "" }: Props) {
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef(onChange);
  const uploadingRef = useRef(onUploading);
  const saveShortcutRef = useRef(onSaveShortcut);
  saveShortcutRef.current = onSaveShortcut;
  changeRef.current = onChange;
  uploadingRef.current = onUploading;
  const jobs = useRef(new Set<{ bookmark: SelectionBookmark }>());
  const initialContent = useRef(toSummaryHtml(content));

  const wrapper = useRef<HTMLDivElement>(null);
  const slashMenuId = useId();
  const [slash, setSlash] = useState<{ match: SummarySlashMatch; index: number } | null>(null);
  const activeSlash = useRef<typeof slash>(null);
  const dismissedSlash = useRef<SummarySlashMatch | null>(null);
  const outlineRef = useRef(onShowOutline);
  outlineRef.current = onShowOutline;
  const linkJob = useRef<{ bookmark: SelectionBookmark; commandText: string | undefined } | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const linkHint = useId();
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkAlt, setLinkAlt] = useState("");
  const [linkError, setLinkError] = useState("");

  function updateSlash(match: SummarySlashMatch | null, index = 0) {
    const previous = activeSlash.current;
    if (!match && !previous) return;
    if (match && sameSlash(match, previous?.match) && previous?.index === index) return;
    const next = match ? { match, index } : null;
    activeSlash.current = next;
    setSlash(next);
  }

  function dismissSlash(match = activeSlash.current?.match) {
    if (match) dismissedSlash.current = match;
    updateSlash(null);
  }

  function openImageLink(selection: Selection, commandText?: string) {
    dismissSlash();
    linkJob.current = { bookmark: selection.getBookmark(), commandText };
    setLinkValue("");
    setLinkAlt("");
    setLinkError("");
    setLinkOpen(true);
  }
  useEffect(() => { if (linkOpen) linkInput.current?.focus({ preventScroll: true }); }, [linkOpen]);

  function closeImageLink() {
    linkJob.current = null;
    // Cancellation keeps the command text so Enter can reopen the same link form.
    dismissedSlash.current = null;
    setLinkOpen(false);
    // ProseMirror restores the caret without scrolling the editor into view.
    const instance = editorRef.current;
    if (instance && !instance.isDestroyed) instance.view.focus();
  }

  function insertImageLink() {
    const instance = editorRef.current;
    const job = linkJob.current;
    if (!instance || instance.isDestroyed || !job) return;
    const src = summaryImageUrl(linkValue);
    if (!src) {
      setLinkError("Cole um endereço HTTPS direto da imagem.");
      linkInput.current?.focus({ preventScroll: true });
      return;
    }
    const selection = job.bookmark.resolve(instance.state.doc);
    if (job.commandText !== undefined && instance.state.doc.textBetween(selection.from, selection.to) !== job.commandText) {
      setLinkError("O comando mudou. Cancele e tente novamente no ponto de inserção.");
      return;
    }
    const node = instance.schema.nodes["image"];
    if (!node) return;
    instance.view.dispatch(instance.state.tr.setSelection(selection)
      .replaceSelectionWith(node.create({ src, alt: linkAlt.trim() || null })));
    closeImageLink();
  }

  function runSlash(command: SummarySlashId, match: SummarySlashMatch) {
    const instance = editorRef.current;
    if (!instance || instance.isDestroyed || !sameSlash(match, getSummarySlashMatch(instance.state))) return;
    dismissSlash(match);
    if (command === "imagem") {
      openImageLink(TextSelection.create(instance.state.doc, match.from, match.to), match.text);
    } else if (command === "sumario") {
      if (!outlineRef.current) return;
      instance.commands.deleteRange({ from: match.from, to: match.to });
      outlineRef.current();
    } else {
      applySummaryBlockCommand(instance, command, match);
    }
  }

  async function insertImages(files: File[], position?: number, source?: string | null) {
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
        const state = instance.state;
        const target = job.bookmark.resolve(state.doc);
        const tr = state.tr.setSelection(target)
          .replaceSelectionWith(node.create({ src, alt: file.name, source: images.length === 1 ? source : null }));
        const nextImage = tr.selection.getBookmark();
        // An upload can finish while the user is already typing somewhere else.
        if (!target.eq(state.selection)) tr.setSelection(state.selection.map(tr.doc, tr.mapping));
        instance.view.dispatch(tr);
        job.bookmark = nextImage;
      }
    } catch { toast.error("Não foi possível inserir a imagem. Tente novamente."); }
    finally {
      jobs.current.delete(job);
      if (!instance.isDestroyed) uploadingRef.current(jobs.current.size > 0);
    }
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Underline, Highlight, Link.configure({ openOnClick: false }), TextAlign.configure({ types: ["heading", "paragraph"] }), TaskList, TaskItem.configure({ nested: true }), Table.configure({ resizable: true, cellMinWidth: 96 }), TableRow, TableHeader, TableCell, SummaryCallout, SummaryImage, SummaryImageRow, Placeholder.configure({ placeholder: "Escreva seu resumo…" })],
    content: initialContent.current,
    editorProps: {
      attributes: { "aria-label": "Conteúdo do resumo", role: "textbox", "aria-multiline": "true" },
      handleKeyDown: (view, event) => {
        if (!event.isComposing && !linkJob.current && event.ctrlKey && !event.metaKey && !event.altKey && !event.getModifierState?.("AltGraph")) {
          // Word PT-BR: localize only while this editable document has focus.
          // Keep native selection, clipboard, navigation and the Mac Cmd shortcuts.
          const instance = editorRef.current;
          if (instance?.isEditable && !instance.isDestroyed) {
            const key = event.key.toLowerCase();
            const commands = instance.commands;
            let action: (() => unknown) | undefined;
            if (event.shiftKey) {
              if (key === "l") action = () => commands.toggleBulletList();
              if (key === "n") action = () => commands.setParagraph();
            } else {
              switch (key) {
                case "n": action = () => commands.toggleBold(); break;
                case "b": if (saveShortcutRef.current) action = () => saveShortcutRef.current?.(); break;
                case "s": action = () => commands.toggleUnderline(); break;
                case "i": action = () => commands.toggleItalic(); break;
                case "e": action = () => commands.setTextAlign("center"); break;
                case "q": action = () => commands.setTextAlign("left"); break;
                case "r": action = () => commands.setTextAlign("right"); break;
                case "j": action = () => commands.setTextAlign("justify"); break;
                case ".": action = () => commands.toggleBulletList(); break;
                case "/": action = () => commands.toggleOrderedList(); break;
                case " ": action = () => commands.unsetAllMarks(); break;
                case "z": action = () => commands.undo(); break;
                case "y": action = () => commands.redo(); break;
              }
            }
            if (action) {
              // Prevent browser defaults even if the command cannot run in the current node.
              event.preventDefault();
              event.stopPropagation();
              action();
              return true;
            }
          }
        }
        if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing || linkJob.current) return false;
        const match = getSummarySlashMatch(view.state);
        if (!match || sameSlash(match, dismissedSlash.current)) return false;
        const options = summarySlashOptions(match.query, !!outlineRef.current);
        if (!options.length) return false;
        const index = (sameSlash(match, activeSlash.current?.match) ? activeSlash.current?.index ?? 0 : 0) % options.length;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismissSlash(match);
          return true;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          updateSlash(match, (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
          return true;
        }
        if (event.key !== "Enter") return false;
        const option = options[index];
        if (!option) return false;
        event.preventDefault();
        runSlash(option.id, match);
        return true;
      },
      handlePaste: (view, event, slice) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.some(f => f.type.startsWith("image/"))) {
          // Browsers can supply both a rich fragment and a bitmap. Keep the
          // original text, tables and remote images when the fragment has them.
          const html = event.clipboardData?.getData("text/html");
          const body = html ? new DOMParser().parseFromString(html, "text/html").body : null;
          const preferRich = body?.textContent?.trim() || body?.querySelector('img[src^="https:" i], img[src^="http:" i]');
          if (!preferRich) {
            const uri = event.clipboardData?.getData("text/uri-list").split(/\r?\n/).find(line => line.trim() && !line.startsWith("#"));
            event.preventDefault(); void insertImages(files, undefined, summaryImageSource(uri)); return true;
          }
        }
        let hasImage = false;
        slice.content.descendants(node => { if (node.type.name === "image") hasImage = true; });
        if (!hasImage) return false;
        // Keep ProseMirror's rich paste and paste rules, without jumping to
        // the selection after a potentially tall figure.
        view.dispatch(view.state.tr.replaceSelection(slice).setMeta("paste", true).setMeta("uiEvent", "paste"));
        return true;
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
    onTransaction: ({ transaction, editor: instance }) => {
      for (const job of jobs.current) job.bookmark = job.bookmark.map(transaction.mapping);
      if (linkJob.current) {
        linkJob.current.bookmark = linkJob.current.bookmark.map(transaction.mapping);
        return;
      }
      const match = getSummarySlashMatch(instance.state);
      if (!sameSlash(match, dismissedSlash.current)) dismissedSlash.current = null;
      const visible = match && !dismissedSlash.current && summarySlashOptions(match.query, !!outlineRef.current).length ? match : null;
      updateSlash(visible, sameSlash(visible, activeSlash.current?.match) ? activeSlash.current?.index ?? 0 : 0);
    },
    onBlur: () => { updateSlash(null); },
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
  useEffect(() => {
    const root = wrapper.current;
    if (!root) return undefined;
    const dismiss = () => dismissSlash();
    root.addEventListener("summary-slash:dismiss", dismiss);
    return () => root.removeEventListener("summary-slash:dismiss", dismiss);
  }, [editor]);
  if (!editor) return <LoadingBlock kind="editor" label="Carregando editor…" />;
  const overlayClass = compactToolbar ? "z-[92]" : undefined;
  const renderTool = (tool: Tool) => {
    const active = tool.active ? editor.isActive(tool.active) : false;
    const shortcut = new Map<LucideIcon, string>([[Bold, "Ctrl+N"], [Italic, "Ctrl+I"], [UnderlineIcon, "Ctrl+S"], [AlignLeft, "Ctrl+Q"], [AlignCenter, "Ctrl+E"], [AlignRight, "Ctrl+R"], [AlignJustify, "Ctrl+J"], [List, "Ctrl+Shift+L"], [ListOrdered, "Ctrl+/"], [Undo2, "Ctrl+Z"], [Redo2, "Ctrl+Y"]]).get(tool.icon);
    return (
      <Tooltip key={tool.label}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant={active ? "secondary" : "ghost"}
            size="icon"
            className="size-11 shrink-0"
            data-quick={quickTools.includes(tool)}
            aria-label={tool.label}
            aria-keyshortcuts={shortcut?.replace("Ctrl", "Control")}
            aria-pressed={active}
            disabled={tool.disabled?.(editor) ?? false}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => tool.command(editor)}
          >
            <tool.icon />
          </Button>
        </TooltipTrigger>
        <TooltipContent className={overlayClass}>{tool.label}{shortcut && ` (${shortcut})`}</TooltipContent>
      </Tooltip>
    );
  };
  const heading = ([1, 2, 3] as const).find((level) => editor.isActive("heading", { level }));
  return (
    <div ref={wrapper} className="tiptap-editor relative min-w-0 rounded border border-border bg-background">
      <div className={`sticky z-30 min-w-0 ${compactToolbar ? "top-0" : "top-[var(--topbar-h)]"}`}>
        <TooltipProvider delayDuration={300}>
          <div
            className="summary-toolbar flex max-w-full items-center flex-wrap gap-1 border-b border-border bg-card p-1"
            data-expanded={more}
            onKeyDownCapture={event => {
              if (more && event.key === "Escape" && event.currentTarget.contains(event.target as Node)) {
                event.preventDefault();
                event.stopPropagation();
                setMore(false);
                moreButton.current?.focus();
              }
            }}
            role="toolbar"
            aria-label="Formatação do resumo"
          >
            {quickTools.map(renderTool)}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0"
                  data-quick="true" aria-label="Tabela"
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
            <Button ref={moreButton} type="button" variant="outline" data-quick="true"
              className="h-11 px-2 sm:hidden" aria-expanded={more} aria-label="Mais ferramentas"
              onMouseDown={event => event.preventDefault()} onClick={() => setMore(!more)}>
              {more ? "Menos" : "Mais"}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0"
                  aria-label="Inserir imagem"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus />
                </Button>
              </TooltipTrigger>
              <TooltipContent className={overlayClass}>Inserir imagem</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0"
                  aria-label="Inserir imagem por link" onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    if (linkOpen) { linkInput.current?.focus({ preventScroll: true }); return; }
                    openImageLink(TextSelection.near(editor.state.doc.resolve(editor.state.selection.to)));
                  }}>
                  <Link2 aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent className={overlayClass}>Imagem por link</TooltipContent>
            </Tooltip>
            <SummarySelectionCard editor={editor} area={area} subject={subject} />
            <Select value={heading ? String(heading) : "p"} onValueChange={(v) => { if (v === "p") editor.chain().focus().setParagraph().run(); else if (v === "1" || v === "2" || v === "3") editor.chain().focus().toggleHeading({ level: Number(v) as 1 | 2 | 3 }).run(); }}>
              <SelectTrigger className="h-11 w-32 shrink-0" aria-label="Estilo do texto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={overlayClass}><SelectItem value="p">Parágrafo</SelectItem><SelectItem value="1">Título 1</SelectItem><SelectItem value="2">Título 2</SelectItem><SelectItem value="3">Título 3</SelectItem></SelectContent>
            </Select>
            {otherTools.map(renderTool)}
          </div>
        </TooltipProvider>
        <input ref={fileRef} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" multiple onChange={(e) => { void insertImages(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        {linkOpen && (
          <div className="absolute inset-x-0 top-full max-h-[60dvh] space-y-2 overflow-y-auto overscroll-contain rounded-b-md border border-border bg-card p-3 shadow-lg" role="group" aria-label="Inserir imagem por link"
            onKeyDown={event => {
              if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
                event.preventDefault(); insertImageLink();
              }
            }}>
            <p id={linkHint} className="text-xs text-muted-foreground">
              Cole o endereço direto da imagem. Ela fica hospedada no site de origem. Atalho: /imagem + Enter.
            </p>
            <label className="grid min-w-0 gap-1 text-sm">Link da imagem
              <input ref={linkInput} type="url" className="field min-h-11 min-w-0" placeholder="https://exemplo.com/figura.png"
                aria-describedby={linkHint} aria-invalid={!!linkError} value={linkValue}
                onChange={event => { setLinkValue(event.target.value); setLinkError(""); }} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm">Descrição da imagem (opcional)
              <input className="field min-h-11 min-w-0" value={linkAlt} onChange={event => setLinkAlt(event.target.value)} />
            </label>
            {linkError && <p role="alert" className="text-sm text-destructive">{linkError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-11" onClick={insertImageLink}>Inserir no resumo</Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={closeImageLink}>Cancelar link</Button>
            </div>
          </div>
        )}
      </div>
      <SummaryImageGallery><EditorContent editor={editor} /></SummaryImageGallery>
      {slash && (
        <SummarySlashMenu editor={editor} container={wrapper} match={slash.match} active={slash.index}
          menuId={slashMenuId} canShowOutline={!!onShowOutline}
          onActivate={index => updateSlash(slash.match, index)} onPick={command => runSlash(command, slash.match)} />
      )}
    </div>
  );
}
