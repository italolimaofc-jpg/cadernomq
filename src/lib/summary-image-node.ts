import { mergeAttributes } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import { shortSummaryImageSource, summaryImageSource } from "./summary-image-source";

const figureSelector = 'figure[data-summary-image="true"]';
const captionSelector = ':scope > figcaption > a[href]';

function imageAttributes(img: HTMLImageElement, source?: string | null) {
  const src = img.getAttribute("src")?.trim();
  if (!src || /^(?:data|blob|file|javascript|vbscript):/i.test(src)) return false;
  return { src, alt: img.getAttribute("alt"), title: img.getAttribute("title"), source: summaryImageSource(source) };
}

export const SummaryImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      source: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [
      {
        tag: figureSelector,
        getAttrs: element => {
          if (typeof element === "string") return false;
          const img = element.querySelector<HTMLImageElement>(":scope > img[src]");
          const explicit = element.querySelector(captionSelector)?.getAttribute("href");
          return img ? imageAttributes(img, explicit) : false;
        },
      },
      {
        tag: "img[src]",
        getAttrs: element => typeof element === "string" ? false : imageAttributes(element as HTMLImageElement),
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const source = summaryImageSource(node.attrs["source"]) ?? summaryImageSource(node.attrs["src"]);
    return ["figure", { "data-summary-image": "true" },
      ["img", mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { referrerpolicy: "no-referrer" })],
      ["figcaption", {}, "Fonte: ", source
        ? ["a", { href: source, target: "_blank", rel: "noopener noreferrer", title: source }, shortSummaryImageSource(source)]
        : "não informada",
      ],
    ];
  },
});
