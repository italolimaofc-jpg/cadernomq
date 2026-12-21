import { isSharedKitWebp } from "./shared-kit-image-format";
import { mergeAttributes, ReactNodeViewRenderer } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import { SummaryResizableImage } from "@/components/SummaryResizableImage";
import { summaryImageWidth } from "./summary-image-width";
import { shortSummaryImageSource, summaryImageSource } from "./summary-image-source";

const figureSelector = 'figure[data-summary-image="true"]';
const sourceSelector = ":scope > figcaption > a[href]";
const captionSelector = ':scope > figcaption > p[data-summary-image-caption="true"]';

function imageAttributes(
  img: HTMLImageElement,
  source?: string | null,
  width?: string | null,
  caption?: string | null,
) {
  const src = img.getAttribute("src")?.trim();
  if (!src || (/^(?:data|blob|file|javascript|vbscript):/i.test(src) && !isSharedKitWebp(src)))
    return false;
  return {
    src,
    alt: img.getAttribute("alt"),
    title: img.getAttribute("title"),
    source: summaryImageSource(source),
    widthPercent: summaryImageWidth(width),
    caption: caption?.trim() ? caption : null,
  };
}

export const SummaryImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      source: { default: null, rendered: false },
      caption: { default: null, rendered: false },
      widthPercent: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [
      {
        tag: figureSelector,
        getAttrs: (element) => {
          if (typeof element === "string") return false;
          const img = element.querySelector<HTMLImageElement>(":scope > img[src]");
          const source = element.querySelector(sourceSelector)?.getAttribute("href");
          const caption = element.querySelector(captionSelector)?.textContent;
          return img
            ? imageAttributes(
                img,
                source,
                element.getAttribute("data-summary-image-width"),
                caption,
              )
            : false;
        },
      },
      {
        tag: "img[src]",
        getAttrs: (element) =>
          typeof element === "string" ? false : imageAttributes(element as HTMLImageElement),
      },
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(SummaryResizableImage);
  },
  renderHTML({ node, HTMLAttributes }) {
    const source =
      summaryImageSource(node.attrs["source"]) ?? summaryImageSource(node.attrs["src"]);
    const width = summaryImageWidth(node.attrs["widthPercent"]);
    const caption = node.attrs["caption"];
    return [
      "figure",
      {
        "data-summary-image": "true",
        ...(width === null ? {} : { "data-summary-image-width": width, style: `width: ${width}%` }),
      },
      [
        "img",
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
          referrerpolicy: "no-referrer",
        }),
      ],
      [
        "figcaption",
        {},
        ...(typeof caption === "string" && caption.trim()
          ? [["p", { "data-summary-image-caption": "true" }, caption]]
          : []),
        "Fonte: ",
        source
          ? [
              "a",
              { href: source, target: "_blank", rel: "noopener noreferrer", title: source },
              shortSummaryImageSource(source),
            ]
          : "não informada",
      ],
    ];
  },
});
