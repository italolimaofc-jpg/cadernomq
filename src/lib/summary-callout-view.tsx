import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_CALLOUT_TITLE,
  SUMMARY_CALLOUT_COLORS,
  summaryCalloutColor,
  summaryCalloutTitle,
} from "./summary-callout";

export function SummaryCalloutView({ node, editor, updateAttributes }: NodeViewProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: "", color: "padrao" });
  const title = summaryCalloutTitle(node.attrs["title"]);
  const color = summaryCalloutColor(node.attrs["color"]);
  const startEditing = () => {
    setDraft({ title, color });
    setEditing(true);
  };
  const save = () => {
    updateAttributes({ title: summaryCalloutTitle(draft.title), color: summaryCalloutColor(draft.color) });
    setEditing(false);
  };

  return (
    <NodeViewWrapper as="aside" data-summary-callout="true" data-callout-color={color}>
      <div className="summary-callout-controls" contentEditable={false}>
        <div className="summary-callout-heading">
          <span>{title || DEFAULT_CALLOUT_TITLE}</span>
          {editor.isEditable && !editing && (
            <Button type="button" variant="ghost" size="sm" className="h-auto gap-1 px-2 py-1"
              aria-label="Editar título e cor do destaque" onClick={startEditing}>
              <Pencil className="size-3" aria-hidden="true" />
              Editar
            </Button>
          )}
        </div>
        {editing && editor.isEditable && (
          <div className="summary-callout-fields" role="group" aria-label="Personalizar destaque"
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.stopPropagation();
                setEditing(false);
              }
              if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
                event.preventDefault();
                save();
              }
            }}>
            <label>
              Título
              <input className="field" placeholder={DEFAULT_CALLOUT_TITLE} maxLength={120} value={draft.title}
                onChange={event => setDraft({ ...draft, title: event.target.value })} />
            </label>
            <label>
              Cor
              <select className="field" value={draft.color} onChange={event => setDraft({ ...draft, color: event.target.value })}>
                {SUMMARY_CALLOUT_COLORS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <Button type="button" size="sm" onClick={save}>Salvar destaque</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancelar</Button>
          </div>
        )}
      </div>
      <NodeViewContent className="summary-callout-content" />
    </NodeViewWrapper>
  );
}
