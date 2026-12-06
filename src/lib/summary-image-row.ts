import { Node, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export const SummaryImageRow = Node.create({
  name: "summaryImageRow",
  group: "block",
  content: "image+",
  defining: true,
  parseHTML: () => [{ tag: 'div[data-summary-image-row="true"]' }],
  renderHTML: () => ["div", { "data-summary-image-row": "true" }, 0],
});

const isBlank = (node: ProseMirrorNode) => node.type.name === "paragraph" && node.content.size === 0;
type ImagePair = { from: number; to: number; first: ProseMirrorNode; second: ProseMirrorNode; selectedIndex: 0 | 1 };

function adjacentPair(editor: Editor, position: number): ImagePair | null {
  const { doc, schema } = editor.state;
  const row = schema.nodes["summaryImageRow"];
  const image = schema.nodes["image"];
  if (!row || editor.isDestroyed || position < 0 || position > doc.content.size) return null;
  const resolved = doc.resolve(position);
  const { parent, nodeAfter } = resolved;
  if (!nodeAfter || nodeAfter.type !== image || parent.type === row) return null;
  const current = resolved.index();
  let rightPos = position + nodeAfter.nodeSize;
  for (let i = current + 1; i < parent.childCount; i++) {
    const sibling = parent.child(i);
    if (isBlank(sibling)) { rightPos += sibling.nodeSize; continue; }
    if (sibling.type === image && parent.canReplaceWith(current, i + 1, row)) {
      return { from: position, to: rightPos + sibling.nodeSize, first: nodeAfter, second: sibling, selectedIndex: 0 };
    }
    break;
  }
  let leftPos = position;
  for (let i = current - 1; i >= 0; i--) {
    const sibling = parent.child(i);
    leftPos -= sibling.nodeSize;
    if (isBlank(sibling)) continue;
    if (sibling.type === image && parent.canReplaceWith(i, current + 1, row)) {
      return { from: leftPos, to: position + nodeAfter.nodeSize, first: sibling, second: nodeAfter, selectedIndex: 1 };
    }
    break;
  }
  return null;
}

export function summaryImageRowAction(editor: Editor, position: number | undefined) {
  if (position === undefined || editor.isDestroyed || position < 0 || position > editor.state.doc.content.size) return null;
  const current = editor.state.doc.resolve(position);
  if (current.nodeAfter?.type.name !== "image") return null;
  if (current.parent.type.name === "summaryImageRow") return "split";
  return adjacentPair(editor, position) ? "combine" : null;
}

export function combineSummaryImages(editor: Editor, position: number) {
  const pair = adjacentPair(editor, position);
  const type = editor.state.schema.nodes["summaryImageRow"];
  if (!pair || !type) return false;
  const row = type.createChecked(null, [pair.first, pair.second]);
  const tr = editor.state.tr.replaceWith(pair.from, pair.to, row);
  const selectedPos = pair.from + 1 + (pair.selectedIndex === 1 ? pair.first.nodeSize : 0);
  editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, selectedPos)).scrollIntoView());
  return true;
}

export function splitSummaryImages(editor: Editor, position: number) {
  const { doc } = editor.state;
  if (editor.isDestroyed || position < 0 || position > doc.content.size) return false;
  const resolved = doc.resolve(position);
  const row = resolved.parent;
  if (row.type.name !== "summaryImageRow" || resolved.depth < 1 || resolved.nodeAfter?.type.name !== "image") return false;
  const host = resolved.node(-1);
  const index = resolved.index(-1);
  if (!host.canReplace(index, index + 1, row.content)) return false;
  const start = resolved.before();
  const tr = editor.state.tr.replaceWith(start, start + row.nodeSize, row.content);
  editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, position - 1)).scrollIntoView());
  return true;
}
