import { parseAnkiPackage } from "./anki-package";

self.addEventListener("message", async (event: MessageEvent<File>) => {
  try {
    const preview = await parseAnkiPackage(event.data);
    self.postMessage({ ok: true, preview });
  } catch (error) {
    self.postMessage({
      ok: false,
      message: error instanceof Error ? error.message : "Arquivo Anki inválido.",
    });
  }
});
