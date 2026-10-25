async function open(file: File) {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

/** Text with "[[PÁGINA n]]" markers so the AI can tell which page each question is on. */
export async function pdfToText(file: File, onProgress?: (p: number) => void): Promise<string> {
  const doc = await open(file);
  let text = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const c = await page.getTextContent();
    text += `[[PÁGINA ${i}]]\n` + c.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("") + "\n\n";
    onProgress?.(i / doc.numPages);
  }
  return text.trim();
}

/** Renders the given pages as JPEG blobs. */
export async function renderPages(file: File, pages: number[]): Promise<Map<number, Blob>> {
  const doc = await open(file);
  const out = new Map<number, Blob>();
  for (const n of pages) {
    if (n < 1 || n > doc.numPages) continue;
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    if (blob) out.set(n, blob);
  }
  return out;
}
