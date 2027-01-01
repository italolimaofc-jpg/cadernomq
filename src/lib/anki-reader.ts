import type { AnkiPreview } from "./anki-package";
export function readAnkiPackage(file: File): Promise<AnkiPreview> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./anki-worker.ts", import.meta.url), { type: "module" });
    const timeout = setTimeout(
      () =>
        finish(
          new Error("A leitura do pacote Anki excedeu 90 segundos. Exporte subbaralhos menores."),
        ),
      90_000,
    );
    function finish(error?: Error, preview?: AnkiPreview) {
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(error);
      else if (preview) resolve(preview);
      else reject(Error("Resposta de importação inválida."));
    }
    worker.onmessage = (event) =>
      event.data?.ok
        ? finish(undefined, event.data.preview)
        : finish(Error(event.data?.message ?? "Arquivo Anki inválido."));
    worker.onerror = () => finish(Error("Não foi possível ler o pacote Anki neste navegador."));
    worker.onmessageerror = () => finish(Error("Não foi possível receber a prévia Anki."));
    worker.postMessage(file);
  });
}
