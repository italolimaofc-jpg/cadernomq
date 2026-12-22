import { Maximize2 } from "lucide-react";
import { useId, useState } from "react";
import type { QuestionImagePresentation } from "@/lib/question-image-presentation";
import { ImageViewer, type GalleryRequest } from "./ImageViewer";

export function QuestionImages({
  images,
  questionNumber,
  presentation,
}: {
  images: readonly string[];
  questionNumber: number;
  presentation?: QuestionImagePresentation | undefined;
}) {
  const [request, setRequest] = useState<GalleryRequest | null>(null);
  const [failed, setFailed] = useState<Record<number, string>>({});
  const captionId = useId();
  if (!images.length) return null;
  const columns = images.length > 1 && presentation?.layout === "side-by-side";
  const figures = images.map((src, index) => ({
    src,
    alt:
      presentation?.captions[index]?.trim() || `Imagem ${index + 1} da questão ${questionNumber}`,
    caption: presentation?.captions[index],
  }));
  return (
    <>
      <div
        role="group"
        aria-label={`Miniaturas da questão ${questionNumber}`}
        className={`mt-4 grid min-w-0 grid-cols-1 gap-3 ${columns ? "sm:grid-cols-2" : ""}`}
      >
        {figures.map(({ src, alt, caption }, i) => (
          <figure
            key={src + i}
            className={`m-0 w-fit min-w-0 max-w-full self-start ${columns ? "" : "md:max-w-[50%]"}`}
          >
            <button
              type="button"
              aria-haspopup={failed[i] === src ? undefined : "dialog"}
              aria-label={
                failed[i] === src
                  ? `Tentar novamente a imagem ${i + 1}`
                  : `Abrir imagem ${i + 1} em tela cheia`
              }
              aria-describedby={caption ? `${captionId}-${i}` : undefined}
              className="relative block min-h-11 max-w-full cursor-zoom-in rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              onClick={(event) => {
                if (failed[i] === src) {
                  setFailed((previous) => {
                    const next = { ...previous };
                    delete next[i];
                    return next;
                  });
                } else setRequest({ images: figures, index: i, opener: event.currentTarget });
              }}
            >
              {failed[i] === src ? (
                <span className="block cursor-pointer rounded-md border border-border p-3 text-sm">
                  <span role="status">A imagem {i + 1} não carregou.</span>
                  <span className="block font-semibold text-primary-text underline">
                    Tentar novamente
                  </span>
                </span>
              ) : (
                <>
                  <img
                    src={src}
                    onError={() => setFailed((previous) => ({ ...previous, [i]: src }))}
                    alt={alt}
                    className="block h-auto max-h-64 w-auto max-w-full rounded-md border border-border object-contain sm:max-h-72"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <span
                    className="pointer-events-none absolute right-2 top-2 rounded-md border border-border bg-background/90 p-2 text-foreground"
                    aria-hidden="true"
                  >
                    <Maximize2 className="size-4" />
                  </span>
                </>
              )}
            </button>
            {!caption?.trim() && (
              <figcaption className="text-xs text-muted-foreground">
                Descrição pendente de revisão
              </figcaption>
            )}
            {caption && (
              <figcaption
                id={`${captionId}-${i}`}
                className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]"
              >
                {caption}
              </figcaption>
            )}
          </figure>
        ))}
      </div>
      <ImageViewer
        request={request}
        title={`Imagens da questão ${questionNumber}`}
        onClose={() => setRequest(null)}
      />
    </>
  );
}
