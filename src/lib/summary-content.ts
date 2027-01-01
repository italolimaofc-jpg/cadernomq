import { isSharedKitWebp } from "./shared-kit-image-format";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeParse from "rehype-parse";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import type { Root, Element } from "hast";
import { summaryImageWidth } from "./summary-image-width";
import { summaryCalloutColor, summaryCalloutTitle } from "./summary-callout";

const schema: typeof defaultSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.["src"] ?? []), "data"],
  },
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "u",
    "s",
    "mark",
    "label",
    "input",
    "aside",
    "figure",
    "figcaption",
  ],
  attributes: {
    ...defaultSchema.attributes,
    p: ["style", ["dataSummaryImageCaption", "true"]],
    h1: ["style"],
    h2: ["style"],
    h3: ["style"],
    ul: ["dataType"],
    li: ["dataType", "dataChecked"],
    input: [["type", "checkbox"], "checked", "disabled"],
    aside: [["dataSummaryCallout", "true"], "dataCalloutTitle", "dataCalloutColor"],
    figure: [["dataSummaryImage", "true"], "dataSummaryImageWidth"],
    img: [...(defaultSchema.attributes?.["img"] ?? []), "width", "height"],
    div: [...(defaultSchema.attributes?.["div"] ?? []), ["dataSummaryImageRow", "true"]],
    th: ["colSpan", "rowSpan"],
    td: ["colSpan", "rowSpan"],
  },
};

/** Only safe formatting survives; shared HTML never executes scripts or arbitrary CSS. */
function normalizeFormatting() {
  return (tree: Root) => {
    function visit(node: Root | Element) {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        if (typeof child.properties["style"] === "string") {
          const alignment = /^\s*text-align:\s*(left|center|right|justify);?\s*$/.exec(
            child.properties["style"],
          );
          if (alignment?.[1]) child.properties["style"] = `text-align: ${alignment[1]}`;
          else delete child.properties["style"];
        }
        if (child.tagName === "aside") {
          const isCallout = child.properties["dataSummaryCallout"] === "true";
          const title = isCallout ? summaryCalloutTitle(child.properties["dataCalloutTitle"]) : "";
          const color = isCallout
            ? summaryCalloutColor(child.properties["dataCalloutColor"])
            : "padrao";
          if (title) child.properties["dataCalloutTitle"] = title;
          else delete child.properties["dataCalloutTitle"];
          if (color !== "padrao") child.properties["dataCalloutColor"] = color;
          else delete child.properties["dataCalloutColor"];
        }
        if (child.tagName === "figure") {
          const width =
            child.properties["dataSummaryImage"] === "true"
              ? summaryImageWidth(child.properties["dataSummaryImageWidth"])
              : null;
          if (width === null) delete child.properties["dataSummaryImageWidth"];
          else child.properties["style"] = `width: ${width}%`;
        }
        if (child.tagName === "input") child.properties["disabled"] = true;
        if (child.tagName === "img") {
          child.properties["referrerPolicy"] = "no-referrer";
          for (const dimension of ["width", "height"] as const) {
            const value = Number(child.properties[dimension]);
            if (Number.isSafeInteger(value) && value > 0) child.properties[dimension] = value;
            else delete child.properties[dimension];
          }
        }
        if (child.tagName === "a") {
          child.properties["target"] = "_blank";
          child.properties["rel"] = ["noopener", "noreferrer"];
        }
        if (child.tagName === "ul") {
          const items = child.children.filter(
            (item): item is Element => item.type === "element" && item.tagName === "li",
          );
          for (const item of items) {
            const checkbox = item.children.find(
              (c): c is Element =>
                c.type === "element" &&
                c.tagName === "input" &&
                c.properties["type"] === "checkbox",
            );
            if (!checkbox) continue;
            child.properties["dataType"] = "taskList";
            item.properties["dataType"] = "taskItem";
            item.properties["dataChecked"] = checkbox.properties["checked"] ? "true" : "false";
            item.children = [
              { type: "element", tagName: "label", properties: {}, children: [checkbox] },
              {
                type: "element",
                tagName: "div",
                properties: {},
                children: item.children.filter((c) => c !== checkbox),
              },
            ];
          }
        }
        visit(child);
      }
    }
    visit(tree);
  };
}

function safeInlineImages() {
  return (tree: Root) => {
    const visit = (node: Root | Element) => {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        const src = child.properties["src"];
        if (
          typeof src === "string" &&
          /^\s*data:/i.test(src) &&
          (child.tagName !== "img" || !isSharedKitWebp(src))
        )
          delete child.properties["src"];
        visit(child);
      }
    };
    visit(tree);
  };
}

const htmlProcessor = unified()
  .use(rehypeParse, { fragment: true })
  .use(safeInlineImages)
  .use(rehypeSanitize, schema)
  .use(normalizeFormatting)
  .use(rehypeStringify);
const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(safeInlineImages)
  .use(rehypeSanitize, schema)
  .use(normalizeFormatting)
  .use(rehypeStringify);

export function toSummaryTree(content: string): Root {
  const isHtml = /^\s*<(?:p|h[1-6]|ul|ol|blockquote|pre|table|div|img|hr|aside|figure)\b/i.test(
    content,
  );
  return isHtml
    ? htmlProcessor.runSync(htmlProcessor.parse(content))
    : markdownProcessor.runSync(markdownProcessor.parse(content));
}

export function stringifySummaryTree(tree: Root): string {
  return htmlProcessor.stringify(tree);
}

export function toSummaryHtml(content: string): string {
  return stringifySummaryTree(toSummaryTree(content));
}

export function summaryExcerpt(content: string): string {
  const tree = toSummaryTree(content);
  function text(node: Root | Element): string {
    return node.children
      .map((child) =>
        child.type === "text" ? child.value : child.type === "element" ? text(child) : "",
      )
      .join(" ");
  }
  return text(tree).replace(/\s+/g, " ").trim().slice(0, 160);
}

export const SUMMARY_AUTOSAVE_DELAY = 1500;
export function scheduleSummarySave(save: () => void): () => void {
  const timer = setTimeout(save, SUMMARY_AUTOSAVE_DELAY);
  return () => clearTimeout(timer);
}

/** New external images use explicit HTTPS URLs; the browser loads them without a proxy. */
export function summaryImageUrl(value: string): string | null {
  const input = value.trim();
  if (!/^https:\/\//i.test(input) || /[\s\\]/.test(input)) return null;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !host.includes(".") ||
      /^\d+(?:\.\d+){3}$/.test(host) ||
      /(?:^|\.)(localhost|local|internal)$/.test(host) ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
