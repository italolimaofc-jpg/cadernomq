import { Node, ReactNodeViewRenderer, type Editor } from "@tiptap/react";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import { summaryCalloutColor, summaryCalloutTitle } from "./summary-callout";
import { SummaryCalloutView } from "./summary-callout-view";

export const SUMMARY_SLASH_COMMANDS = [
  { id: "imagem", label: "Imagem por link", hint: "Insere uma figura por endereço HTTPS" },
  { id: "tabela", label: "Tabela", hint: "Insere uma tabela 3 × 3" },
  { id: "checklist", label: "Checklist", hint: "Inicia uma lista de tarefas" },
  { id: "destaque", label: "Destaque", hint: "Cria um quadro para pontos importantes" },
  { id: "sumario", label: "Sumário", hint: "Navega pelos títulos do resumo" },
] as const;
export type SummarySlashId = (typeof SUMMARY_SLASH_COMMANDS)[number]["id"];
export type SummarySlashMatch = { from: number; to: number; query: string; text: string };
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function getSummarySlashMatch(state: EditorState): SummarySlashMatch | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name !== "paragraph" || $from.parentOffset !== $from.parent.content.size) return null;
  const text = $from.parent.textContent;
  const command = /^\/([\p{L}\p{M}]{0,24})$/u.exec(text);
  if (!command || $from.parent.content.size !== text.length) return null;
  return { from: $from.start(), to: $from.pos, query: fold(command[1] ?? ""), text };
}

export function summarySlashOptions(query: string, canShowOutline: boolean) {
  return SUMMARY_SLASH_COMMANDS.filter(c => (c.id !== "sumario" || canShowOutline) && c.id.startsWith(query));
}

export const SummaryCallout = Node.create({
  name: "summaryCallout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML() { return [{ tag: 'aside[data-summary-callout="true"]' }]; },
  addAttributes() {
    return {
      title: {
        default: "",
        parseHTML: element => summaryCalloutTitle(element.getAttribute("data-callout-title")),
        renderHTML: attrs => {
          const title = summaryCalloutTitle(attrs["title"]);
          return title ? { "data-callout-title": title } : {};
        },
      },
      color: {
        default: "padrao",
        parseHTML: element => summaryCalloutColor(element.getAttribute("data-callout-color")),
        renderHTML: attrs => {
          const color = summaryCalloutColor(attrs["color"]);
          return color === "padrao" ? {} : { "data-callout-color": color };
        },
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    return ["aside", { "data-summary-callout": "true", ...HTMLAttributes }, 0];
  },
  addNodeView() { return ReactNodeViewRenderer(SummaryCalloutView); },
});

export function applySummaryBlockCommand(
  editor: Editor,
  command: "tabela" | "checklist" | "destaque",
  { from, to }: SummarySlashMatch,
) {
  const chain = editor.chain().focus().deleteRange({ from, to });
  switch (command) {
    case "tabela":
      return chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case "checklist":
      // Use an insertion rather than a toggle so a command within a task cannot remove its enclosing list.
      return chain.insertContent({ type: "taskList", content: [
        { type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph" }] },
      ] }).run();
    case "destaque":
      return chain.insertContent({ type: "summaryCallout", content: [{ type: "paragraph" }] }).run();
  }
}
