import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeParse from "rehype-parse";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import type { Root, Element } from "hast";

const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "u", "s", "mark", "label", "input"],
  attributes: {
    ...defaultSchema.attributes,
    p: ["style"], h1: ["style"], h2: ["style"], h3: ["style"],
    ul: ["dataType"], li: ["dataType", "dataChecked"],
    input: [["type", "checkbox"], "checked", "disabled"],
    th: ["colSpan", "rowSpan"], td: ["colSpan", "rowSpan"],
  },
};

/** Only safe formatting survives; shared HTML never executes scripts or arbitrary CSS. */
function normalizeFormatting() {
  return (tree: Root) => {
    function visit(node: Root | Element) {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        if (typeof child.properties["style"] === "string") {
          const alignment = /^\s*text-align:\s*(left|center|right);?\s*$/.exec(child.properties["style"]);
          if (alignment?.[1]) child.properties["style"] = `text-align: ${alignment[1]}`;
          else delete child.properties["style"];
        }
        if (child.tagName === "input") child.properties["disabled"] = true;
        if (child.tagName === "a") {
          child.properties["target"] = "_blank";
          child.properties["rel"] = ["noopener", "noreferrer"];
        }
        if (child.tagName === "ul") {
          const items = child.children.filter((item): item is Element => item.type === "element" && item.tagName === "li");
          for (const item of items) {
            const checkbox = item.children.find((c): c is Element => c.type === "element" && c.tagName === "input" && c.properties["type"] === "checkbox");
            if (!checkbox) continue;
            child.properties["dataType"] = "taskList";
            item.properties["dataType"] = "taskItem";
            item.properties["dataChecked"] = checkbox.properties["checked"] ? "true" : "false";
            item.children = [
              { type: "element", tagName: "label", properties: {}, children: [checkbox] },
              { type: "element", tagName: "div", properties: {}, children: item.children.filter((c) => c !== checkbox) },
            ];
          }
        }
        visit(child);
      }
    }
    visit(tree);
  };
}

const htmlProcessor = unified().use(rehypeParse, { fragment: true }).use(rehypeSanitize, schema).use(normalizeFormatting).use(rehypeStringify);
const markdownProcessor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeSanitize, schema).use(normalizeFormatting).use(rehypeStringify);

export function toSummaryHtml(content: string): string {
  const isHtml = /^\s*<(?:p|h[1-6]|ul|ol|blockquote|pre|table|div|img|hr)\b/i.test(content);
  return String((isHtml ? htmlProcessor : markdownProcessor).processSync(content));
}

export const SUMMARY_AUTOSAVE_DELAY = 1500;
export function scheduleSummarySave(save: () => void): () => void {
  const timer = setTimeout(save, SUMMARY_AUTOSAVE_DELAY);
  return () => clearTimeout(timer);
}
