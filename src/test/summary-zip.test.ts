import { File as NodeFile } from "node:buffer";
import JSZip from "jszip";
import { expect, it, vi } from "vitest";
import { importSummaryZip } from "@/lib/summary-zip";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a08sAAAAASUVORK5CYII=", "base64");
const signed = "https://example.supabase.co/storage/v1/object/sign/question-images/a.png?token=private";
async function packageOf(entries: Record<string, string | Buffer>, name = "aula.zip") {
  const zip = new JSZip();
  for (const [path, data] of Object.entries(entries)) zip.file(path, data);
  const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return new NodeFile([new Uint8Array(bytes)], name) as unknown as File;
}

it("monta títulos, tabelas e legendas e envia uma única cópia de uma figura repetida", async () => {
  const file = await packageOf({
    "aula/resumo.html": `<!doctype html><html><head><title>Resumo da aula</title><style>não deve aparecer</style></head><body>
      <h2>Antes da primeira imagem</h2>
      <figure><img src="./imagens/FIG%2001.png" alt="Esquema"><figcaption>Legenda original</figcaption></figure>
      <table><tr><th>Item</th><th>Valor</th></tr><tr><td>A</td><td>42</td></tr></table>
      <figure data-summary-image="true" data-summary-image-width="45"><img src="imagens/FIG%2001.png" alt="Repetida">
        <figcaption>Fonte: <a href="https://acervo.example.org/original">Acervo</a></figcaption></figure>
      <script>alert('x')</script><img src="imagens/ausente.jpg" alt="Figura 3" onerror="alert('x')">
      <p>Texto final</p></body></html>`,
    "aula/imagens/FIG 01.png": png,
    "aula/imagens/não-referenciada.png": png,
  });
  const upload = vi.fn().mockResolvedValue(signed);
  const progress = vi.fn();
  const result = await importSummaryZip(file, { upload, onProgress: progress });
  expect(result).toMatchObject({ title: "Resumo da aula", placed: 2, missing: 1 });
  expect(upload).toHaveBeenCalledOnce();
  expect(upload.mock.calls[0]?.[0]).toMatchObject({ type: "image/png", size: png.byteLength });
  expect(progress.mock.calls).toEqual([[{ done: 0, total: 1 }], [{ done: 1, total: 1 }]]);
  const content = new DOMParser().parseFromString(result.content, "text/html");
  expect(content.body.textContent).toMatch(/Antes da primeira imagem[\s\S]+Legenda original[\s\S]+ItemValorA42[\s\S]+Imagem pendente: Figura 3[\s\S]+Texto final/);
  expect(content.querySelector('table td:last-child')?.textContent).toBe("42");
  expect([...content.images].map(img => [img.alt, img.getAttribute("src")])).toEqual([["Esquema", signed], ["Repetida", signed]]);
  expect(content.querySelector("figure[data-summary-image-width]")?.getAttribute("data-summary-image-width")).toBe("45");
  expect(content.querySelector("figure figcaption > p[data-summary-image-caption]")?.textContent).toBe("Legenda original");
  expect(content.querySelector("figcaption a")?.getAttribute("href")).toBe("https://acervo.example.org/original");
  expect(result.content).not.toMatch(/<script|onerror|não deve aparecer/);
  expect(result.content).not.toContain(`href="${signed}"`);
});

it("mantém o texto e indica imagens inválidas ou que falharam no envio", async () => {
  const file = await packageOf({
    "resumo.html": '<h1>Meu resumo</h1><img src="imagens/falhou.png"><img src="imagens/falsa.png"><img src="imagens/figura.svg"><img src="data:image/png;base64,AAA"><p>Fim</p>',
    "imagens/falhou.png": png,
    "imagens/falsa.png": "<script>x</script>",
    "imagens/figura.svg": "<svg/>",
  });
  const upload = vi.fn().mockRejectedValue(new Error("temporariamente indisponível"));
  const result = await importSummaryZip(file, { upload });
  expect(result).toMatchObject({ title: "Meu resumo", placed: 0, missing: 4 });
  expect(result.content).toContain("[Imagem pendente: falhou.png]");
  expect(result.content).toContain("[Imagem pendente: falsa.png]");
  expect(result.content).toContain("Fim");
  expect(upload).toHaveBeenCalledOnce();
});

it("rejeita pacotes sem resumo inequívoco e caminhos que escapam da pasta", async () => {
  const upload = vi.fn();
  await expect(importSummaryZip(await packageOf({ "arquivo.html": "<p>Teste</p>" }), { upload })).rejects.toThrow("resumo.html");
  await expect(importSummaryZip(await packageOf({ "resumo.html": "<p>A</p>", "copia/resumo.html": "<p>B</p>" }), { upload })).rejects.toThrow("exatamente um");
  await expect(importSummaryZip(await packageOf({ "resumo.html": "<p>A</p>", "a/../../imagem.png": png }), { upload })).rejects.toThrow("caminhos");
  expect(upload).not.toHaveBeenCalled();
});

it("limita o HTML mesmo quando ele está muito comprimido e recusa ZIP inválido", async () => {
  const upload = vi.fn();
  const file = await packageOf({ "resumo.html": "<p>" + "x".repeat(2 * 1024 * 1024) + "</p>" });
  expect(file.size).toBeLessThan(10_000);
  await expect(importSummaryZip(file, { upload })).rejects.toThrow("2 MB");
  await expect(importSummaryZip(new NodeFile(["texto"], "resumo.zip") as unknown as File, { upload })).rejects.toThrow("abrir o ZIP");
  expect(upload).not.toHaveBeenCalled();
});

it("para sem iniciar outro envio ao sair ou trocar de conta", async () => {
  const file = await packageOf({
    "resumo.html": '<img src="um.png"><img src="dois.png">', "um.png": png, "dois.png": png,
  });
  const request = new AbortController();
  const upload = vi.fn(async () => { request.abort(); return signed; });
  await expect(importSummaryZip(file, { upload, signal: request.signal })).rejects.toMatchObject({ name: "AbortError" });
  expect(upload).toHaveBeenCalledOnce();
});

it("mantém legenda editável e fonte em campos separados ao importar uma figura do Caderno", async () => {
  const file = await packageOf({
    "resumo.html": `<figure data-summary-image="true"><img src="a.png" alt="Imagem de teste">
      <figcaption><p data-summary-image-caption="true">Comparação com o exame anterior</p>
        Fonte: <a href="https://acervo.example.org/original">Acervo</a></figcaption></figure>`,
    "a.png": png,
  });
  const imported = await importSummaryZip(file, { upload: vi.fn().mockResolvedValue(signed) });
  const content = new DOMParser().parseFromString(imported.content, "text/html");
  expect(content.querySelector("figcaption p[data-summary-image-caption]")?.textContent).toBe("Comparação com o exame anterior");
  expect(content.querySelector("figcaption > a")?.getAttribute("href")).toBe("https://acervo.example.org/original");
  const missing = await importSummaryZip(file, { upload: vi.fn().mockRejectedValue(new Error("sem imagem")) });
  expect(missing.content).toContain("Imagem pendente: Imagem de teste");
  expect(missing.content).toContain("Comparação com o exame anterior");
});

it("importa um ZIP com 250 imagens distintas, na ordem do HTML", async () => {
  const paths = Array.from({ length: 250 }, (_, i) => `imagens/figura-${i + 1}.png`);
  const archive = await packageOf({
    "resumo.html": "<h1>Resumo longo</h1>" + paths.map((path, i) =>
      `<figure><img src="${path}" alt="Figura ${i + 1}"><figcaption>Legenda ${i + 1}</figcaption></figure>`).join(""),
    ...Object.fromEntries(paths.map(path => [path, png])),
  });
  const upload = vi.fn().mockResolvedValue(signed);
  const progress = vi.fn();
  const result = await importSummaryZip(archive, { upload, onProgress: progress });

  expect(result).toMatchObject({ title: "Resumo longo", placed: 250, missing: 0 });
  expect(upload).toHaveBeenCalledTimes(250);
  expect(progress).toHaveBeenLastCalledWith({ done: 250, total: 250 });
  const content = new DOMParser().parseFromString(result.content, "text/html");
  expect([...content.images].map(img => img.alt)).toEqual(paths.map((_, i) => `Figura ${i + 1}`));
  expect(content.querySelector("figure:last-child figcaption")?.textContent).toBe("Legenda 250");
});

it("rejeita 251 referências antes de começar a enviar imagens", async () => {
  const archive = await packageOf({
    "resumo.html": '<img src="imagens/figura.png">'.repeat(251),
    "imagens/figura.png": png,
  });
  const upload = vi.fn();
  await expect(importSummaryZip(archive, { upload })).rejects.toThrow("até 250 referências a imagens");
  expect(upload).not.toHaveBeenCalled();
});
