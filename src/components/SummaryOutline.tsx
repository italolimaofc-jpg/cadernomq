import { useEffect, useRef, useState, type RefObject } from "react";
import { ListTree } from "lucide-react";

type SectionHeading = { node: HTMLHeadingElement; title: string; level: number };
const selector = ["h1", "h2", "h3", "h4", "h5", "h6"]
  .flatMap(tag => [`.tiptap ${tag}`, `.summary-prose ${tag}`]).join(", ");

function readHeadings(root: HTMLDivElement) {
  const result: SectionHeading[] = [];
  for (const node of root.querySelectorAll<HTMLHeadingElement>(selector)) {
    const title = node.textContent?.replace(/\s+/g, " ").trim();
    if (title && !node.closest(".hidden, [hidden], [aria-hidden='true']")) {
      result.push({ node, title, level: Number(node.tagName.slice(1)) });
    }
  }
  return result;
}

export function SummaryOutline({ id, content, viewport }: {
  id: string;
  content: RefObject<HTMLDivElement | null>;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const [headings, setHeadings] = useState<SectionHeading[]>([]);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    nav.current?.focus({ preventScroll: true });
    nav.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  useEffect(() => {
    const root = content.current;
    if (!root) return undefined;
    const refresh = () => {
      const next = readHeadings(root);
      setHeadings(previous => previous.length === next.length && previous.every((row, i) =>
        row.node === next[i]?.node && row.title === next[i]?.title && row.level === next[i]?.level,
      ) ? previous : next);
    };
    refresh();
    let frame: number | undefined;
    const observer = new MutationObserver(() => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { frame = undefined; refresh(); });
    });
    observer.observe(root, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["class", "hidden", "aria-hidden"],
    });
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [content]);

  function jump(node: HTMLHeadingElement) {
    const parent = viewport.current;
    if (!parent || !node.isConnected) return;
    const toolbar = node.closest(".tiptap-editor")?.querySelector<HTMLElement>(".summary-toolbar");
    const offset = (toolbar?.getBoundingClientRect().height ?? 0) + 14;
    const top = parent.scrollTop + node.getBoundingClientRect().top - parent.getBoundingClientRect().top - offset;
    parent.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  const firstLevel = Math.min(...headings.map(h => h.level), 6);
  return (
    <nav id={id} ref={nav} tabIndex={-1} aria-label="Sumário do resumo"
      className="self-start rounded-lg border border-border bg-card p-3 lg:sticky lg:top-0">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <ListTree className="size-4 text-primary-text" aria-hidden="true" /> Sumário
      </h2>
      {headings.length ? (
        <ol className="mt-2 max-h-[30dvh] space-y-1 overflow-y-auto overscroll-contain lg:max-h-[65dvh]">
          {headings.map(({ node, title, level }, index) => (
            <li key={index} style={{ paddingInlineStart: Math.min(3, level - firstLevel) * 0.65 + "rem" }}>
              <button type="button" onClick={() => jump(node)}
                className="min-h-10 w-full break-words rounded-md px-2 py-1 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                {title}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Formate os títulos das seções para vê-los aqui.</p>
      )}
    </nav>
  );
}
