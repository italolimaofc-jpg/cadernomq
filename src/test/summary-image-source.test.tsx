import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EditorView } from "@tiptap/pm/view";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { shortSummaryImageSource, summaryImageSource } from "@/lib/summary-image-source";
import { toSummaryHtml } from "@/lib/summary-content";

const { uploadImage } = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/images", () => ({ uploadImage }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

const long = "https://cdn.example.org/acervo/" + "figura-cientifica-".repeat(6) + ".png?size=large#placa";
const privateStorage = "https://example.supabase.co/storage/v1/object/sign/question-images/demo/a.png?token=secret";

function paste(element: HTMLElement, html: string, files: File[] = [], uri = "") {
  fireEvent.paste(element, { clipboardData: {
    files, types: ["text/html", "text/plain", "text/uri-list"],
    getData: (name: string) => name === "text/html" ? html : name === "text/uri-list" ? uri : "",
  } });
}

it("trunca só o texto visível e não revela URLs privadas do armazenamento", () => {
  expect(summaryImageSource(long)).toBe(long);
  expect(shortSummaryImageSource(long)).toBe(long.slice(0, 69) + "...");
  expect(shortSummaryImageSource("https://example.org/a.png")).toBe("https://example.org/a.png");
  for (const url of [privateStorage, "javascript:alert(1)", "https://user:secret@example.org/a", "https://cdn.example.org/a?sig=secret", "https://cdn.example.org/a#access_token=secret"]) {
    expect(summaryImageSource(url)).toBeNull();
  }
});

it("preserva o texto e a tabela de uma colagem rica e só abrevia o rótulo da fonte", async () => {
  const changed = vi.fn();
  const scroll = vi.spyOn(EditorView.prototype as EditorView & { scrollToSelection(): void }, "scrollToSelection");
  render(<RichSummaryEditor content="" onChange={changed} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  paste(editor, `<h2>Anotações copiadas</h2><p>Antes da figura.</p><img src="${long}" alt="Placa"><table><tr><td>Dado</td></tr></table>`, [new File(["dados"], "clipboard.png", { type: "image/png" })]);

  const figure = editor.querySelector('figure[data-summary-image="true"]');
  expect(figure?.querySelector("img")).toHaveAttribute("src", long);
  expect(figure?.querySelector("figcaption > a")).toHaveAttribute("href", long);
  expect(figure?.querySelector("figcaption")).toHaveTextContent("Fonte: " + shortSummaryImageSource(long));
  expect(editor).toHaveTextContent("Anotações copiadas");
  expect(editor.querySelector("table")).toHaveTextContent("Dado");
  expect(uploadImage).not.toHaveBeenCalled();
  expect(scroll).not.toHaveBeenCalled();

  const serialized = changed.mock.lastCall?.[0] as string;
  const sanitized = new DOMParser().parseFromString(toSummaryHtml(serialized), "text/html");
  expect(sanitized.querySelector('figure[data-summary-image="true"] figcaption a')?.getAttribute("href")).toBe(long);
  cleanup();
  render(<RichSummaryEditor content={serialized} onChange={vi.fn()} onUploading={vi.fn()} />);
  const reopened = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  expect(reopened.querySelectorAll("figcaption")).toHaveLength(1);
  expect(reopened.querySelector("figcaption a")).toHaveAttribute("href", long);
});

it("não usa o link do armazenamento como fonte quando cola um arquivo sem procedência", async () => {
  uploadImage.mockResolvedValue(privateStorage);
  render(<RichSummaryEditor content="" onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  paste(editor, "", [new File(["dados"], "clipboard.png", { type: "image/png" })]);
  await waitFor(() => expect(editor.querySelector("figcaption")).toHaveTextContent("Fonte: não informada"));
  expect(editor.querySelector("figure img")).toHaveAttribute("src", privateStorage);
  expect(editor.querySelector("figcaption a")).toBeNull();
});

it("mantém uma origem fornecida no clipboard mesmo quando a figura é enviada ao armazenamento", async () => {
  uploadImage.mockResolvedValue(privateStorage);
  render(<RichSummaryEditor content="" onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  paste(editor, "", [new File(["dados"], "clipboard.png", { type: "image/png" })], "# fonte\nhttps://example.org/original.png");
  await waitFor(() => expect(editor.querySelector("figcaption a")).toHaveAttribute("href", "https://example.org/original.png"));
});

it("insere a imagem no ponto da colagem sem tirar o cursor de onde o usuário continuou", async () => {
  let finish!: (url: string) => void;
  uploadImage.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  render(<RichSummaryEditor content="<p>Início</p><p>Trecho de trabalho</p><p>Final</p>"
    onChange={vi.fn()} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  function placeCaret(text: string) {
    const node = Array.from(editor.querySelectorAll("p")).find(p => p.textContent === text)?.firstChild;
    if (!node) throw new Error("Trecho não encontrado");
    editor.focus();
    window.getSelection()?.collapse(node, text.length);
    document.dispatchEvent(new Event("selectionchange"));
  }
  await act(async () => { placeCaret("Trecho de trabalho"); await new Promise(r => setTimeout(r, 40)); });
  paste(editor, "", [new File(["dados"], "clipboard.png", { type: "image/png" })]);
  expect(uploadImage).toHaveBeenCalledTimes(1);
  await act(async () => { placeCaret("Final"); await new Promise(r => setTimeout(r, 40)); });
  const scroll = vi.spyOn(EditorView.prototype as EditorView & { scrollToSelection(): void }, "scrollToSelection");
  await act(async () => { finish(privateStorage); });
  expect(scroll).not.toHaveBeenCalled();
  const figure = editor.querySelector("figure");
  expect(figure?.closest("[data-node-view-wrapper]")?.textContent).toContain("Fonte:");
  const paragraphs = Array.from(editor.children);
  const imageIndex = paragraphs.findIndex(el => el.querySelector("img"));
  expect(imageIndex).toBeGreaterThan(paragraphs.findIndex(el => el.textContent === "Trecho de trabalho"));
  expect(imageIndex).toBeLessThan(paragraphs.findIndex(el => el.textContent === "Final"));
  expect(window.getSelection()?.anchorNode?.textContent).toBe("Final");
});

it("edita e remove uma legenda sem alterar a fonte ou o tamanho", async () => {
  const changed = vi.fn();
  const original = `<figure data-summary-image="true" data-summary-image-width="45">
    <img src="${privateStorage}" alt="Placa">
    <figcaption>Fonte: <a href="${long}">Acervo</a></figcaption>
  </figure>`;
  render(<RichSummaryEditor content={original} onChange={changed} onUploading={vi.fn()} />);
  const editor = await screen.findByRole("textbox", { name: "Conteúdo do resumo" });
  fireEvent.click(await screen.findByRole("button", { name: "Ajustar imagem: Placa" }));
  const caption = screen.getByRole("textbox", { name: "Legenda da imagem" });
  const description = "<script>texto literal</script>\nSegunda linha da legenda";
  fireEvent.change(caption, { target: { value: description } });
  expect(screen.getByRole("textbox", { name: "Legenda da imagem" })).toHaveValue(description);

  const serialized = changed.mock.lastCall?.[0] as string;
  const saved = new DOMParser().parseFromString(toSummaryHtml(serialized), "text/html");
  expect(saved.querySelector("figure")?.getAttribute("data-summary-image-width")).toBe("45");
  const figcaption = saved.querySelector("figcaption");
  expect(figcaption?.firstElementChild?.textContent).toBe(description);
  expect(figcaption?.querySelector(":scope > a")?.getAttribute("href")).toBe(long);
  expect(figcaption?.querySelector("script")).toBeNull();
  expect(editor.querySelector("figcaption a")).toHaveAttribute("href", long);

  cleanup();
  const onReopen = vi.fn();
  render(<RichSummaryEditor content={serialized} onChange={onReopen} onUploading={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Ajustar imagem: Placa" }));
  const reopenedCaption = screen.getByRole("textbox", { name: "Legenda da imagem" });
  expect(reopenedCaption).toHaveValue(description);
  fireEvent.change(reopenedCaption, { target: { value: "" } });
  expect(onReopen.mock.lastCall?.[0]).not.toContain("data-summary-image-caption");
  expect(onReopen.mock.lastCall?.[0]).toContain("Fonte:");
});
