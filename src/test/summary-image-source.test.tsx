import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RichSummaryEditor } from "@/components/RichSummaryEditor";
import { shortSummaryImageSource, summaryImageSource } from "@/lib/summary-image-source";
import { toSummaryHtml } from "@/lib/summary-content";

const { uploadImage } = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/images", () => ({ uploadImage }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
