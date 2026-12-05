export async function openPdf(file: File) {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const doc = await task.promise;
    return { doc, destroy: () => task.destroy() };
  } catch (error) {
    await task.destroy().catch(() => {});
    throw error;
  }
}

export type PdfTextPage = { number: number; text: string };

/** Preserve page markers used by the question importer; optionally expose structured text. */
export async function pdfToText(
  file: File,
  onProgress?: (fraction: number) => void,
  onPage?: (page: PdfTextPage) => void,
): Promise<string> {
  const { doc, destroy } = await openPdf(file);
  try {
    const parts: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
          .join("");
        parts.push(`[[PÁGINA ${i}]]\n${text}\n\n`);
        onPage?.({ number: i, text });
        onProgress?.(i / doc.numPages);
      } finally {
        page.cleanup();
      }
    }
    return parts.join("").trim();
  } finally {
    await destroy();
  }
}

/** Renders the given pages as JPEG blobs. */
export async function renderPages(file: File, pages: number[]): Promise<Map<number, Blob>> {
  const { doc, destroy } = await openPdf(file);
  const out = new Map<number, Blob>();
  try {
    for (const n of pages) {
      if (n < 1 || n > doc.numPages) continue;
      const page = await doc.getPage(n);
      const canvas = document.createElement("canvas");
      try {
        const vp = page.getViewport({ scale: 1.6 });
        canvas.width = vp.width;
        canvas.height = vp.height;
        const canvasContext = canvas.getContext("2d");
        if (!canvasContext) throw new Error("Não foi possível preparar a página do PDF.");
        await page.render({ canvas, canvasContext, viewport: vp }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
        if (blob) out.set(n, blob);
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return out;
  } finally {
    await destroy();
  }
}
