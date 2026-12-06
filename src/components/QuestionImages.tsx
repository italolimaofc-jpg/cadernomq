import { Maximize2 } from "lucide-react";
import { useState } from "react";
import { ImageViewer, type GalleryRequest } from "./ImageViewer";

export function QuestionImages({ images, questionNumber }: {
  images: readonly string[];
  questionNumber: number;
}) {
  const [request, setRequest] = useState<GalleryRequest | null>(null);
  if (!images.length) return null;
  const figures = images.map((src, index) => ({ src, alt: `Imagem ${index + 1} da questão ${questionNumber}` }));
  return (
    <>
      <div className="mt-4 space-y-3">
        {images.map((image, i) => (
          <button
            key={image + i}
            type="button"
            aria-haspopup="dialog"
            aria-label={`Abrir imagem ${i + 1} em tela cheia`}
            className="relative block min-h-11 max-w-full cursor-zoom-in rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            onClick={event => setRequest({ images: figures, index: i, opener: event.currentTarget })}
          >
            <img
              src={image}
              alt={`Imagem ${i + 1} da questão ${questionNumber}`}
              className="block h-auto max-h-[28rem] w-auto rounded-md border border-border object-contain"
              loading="lazy"
            />
            <span className="pointer-events-none absolute right-2 top-2 rounded-md border border-border bg-background/90 p-2 text-foreground" aria-hidden="true">
              <Maximize2 className="size-4" />
            </span>
          </button>
        ))}
      </div>
      <ImageViewer request={request} title={`Imagens da questão ${questionNumber}`} onClose={() => setRequest(null)} />
    </>
  );
}
