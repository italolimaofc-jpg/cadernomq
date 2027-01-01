import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotebookCover } from "@/components/NotebookCover";
import { NotebookDialog } from "@/components/NotebookDialog";

const { saveCard, useNotebookCover } = vi.hoisted(() => ({
  saveCard: vi.fn(),
  useNotebookCover: vi.fn(),
}));
vi.mock("@/lib/notebooks", () => ({
  useNotebookActions: () => ({ saveCard }),
  useNotebookCover,
}));

const png = () => new File(["png"], "clipboard.png", { type: "image/png" });

describe("capas dos cadernos", () => {
  beforeEach(() => {
    useNotebookCover.mockReset().mockReturnValue({});
    saveCard.mockReset().mockResolvedValue("id");
    vi.stubGlobal(
      "URL",
      Object.assign(class extends URL {}, {
        createObjectURL: vi.fn(() => "blob:cover-preview"),
        revokeObjectURL: vi.fn(),
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("mostra o disquete apenas na variante padrão e não substitui uma capa pessoal", () => {
    const { container, rerender } = render(<NotebookCover src={null} isDefault />);
    expect(
      container.querySelector("[data-default-notebook-cover] .lucide-save"),
    ).toBeInTheDocument();
    rerender(<NotebookCover src={null} />);
    expect(container.querySelector("[data-default-notebook-cover]")).not.toBeInTheDocument();
    rerender(<NotebookCover src="data:image/png;base64,cG5n" isDefault />);
    expect(container.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,cG5n");
    expect(container.querySelector("[data-default-notebook-cover]")).not.toBeInTheDocument();
  });

  it("exibe apenas a imagem personalizada na galeria e mantém a capa padrão se ela falhar", () => {
    const src = "data:image/png;base64,cG5n";
    const { container } = render(<NotebookCover src={src} variant="gallery" isDefault />);
    const image = container.querySelector("img")!;
    expect(image).toHaveAttribute("src", src);
    expect(image.parentElement?.children).toHaveLength(1);
    expect(container.querySelector("[aria-hidden]")).toBeNull();

    fireEvent.error(image);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-default-notebook-cover]")).toBeInTheDocument();
  });

  it("cola uma imagem no campo, mostra prévia e usa o mesmo salvamento de arquivo", async () => {
    const onClose = vi.fn();
    render(<NotebookDialog userId="user" mode="create" onClose={onClose} />);
    const dialog = screen.getByRole("dialog");
    const name = within(dialog).getByLabelText("Nome do caderno");
    fireEvent.change(name, { target: { value: "Pediatria" } });
    const paste = within(dialog).getByLabelText("Colar imagem");
    fireEvent.paste(paste, { clipboardData: { files: [png()], items: [] } });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Imagem pronta para salvar");
    expect(dialog.querySelector('img[src="blob:cover-preview"]')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar caderno" }));
    await waitFor(() =>
      expect(saveCard).toHaveBeenCalledExactlyOnceWith(null, "Pediatria", {
        mime: "image/png",
        base64: "cG5n",
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("aceita itens de imagem quando a lista de arquivos vem vazia, sem capturar colagem de texto no nome", () => {
    render(<NotebookDialog userId="user" mode="create" onClose={() => {}} />);
    const name = screen.getByLabelText("Nome do caderno");
    expect(
      fireEvent.paste(name, {
        clipboardData: { files: [], items: [{ kind: "string", type: "text/plain" }] },
      }),
    ).toBe(true);
    fireEvent.paste(name, {
      clipboardData: { files: [], items: [{ kind: "file", type: "image/png", getAsFile: png }] },
    });
    expect(screen.getByRole("status")).toHaveTextContent("Imagem pronta");
  });

  it("não troca a prévia quando a imagem colada for inválida ou ultrapassar o limite", () => {
    render(<NotebookDialog userId="user" mode="create" onClose={() => {}} />);
    const paste = screen.getByLabelText("Colar imagem");
    fireEvent.paste(paste, { clipboardData: { files: [png()], items: [] } });
    for (const file of [
      new File(["svg"], "clipboard.svg", { type: "image/svg+xml" }),
      new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }),
    ]) {
      fireEvent.paste(paste, { clipboardData: { files: [file], items: [] } });
      expect(screen.getByRole("alert")).toHaveTextContent("PNG, JPEG ou WebP de até 2 MB");
      expect(
        screen.getByRole("dialog").querySelector('img[src="blob:cover-preview"]'),
      ).toBeInTheDocument();
    }
  });

  it("salva uma capa de outro tema e reabre com tema e cor selecionados", async () => {
    const bytes = readFileSync("public/notebook-covers/frontal/pediatria-azul.webp");
    const base64 = bytes.toString("base64");
    const fetchCover = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob([Uint8Array.from(bytes)], { type: "image/webp" }),
    });
    vi.stubGlobal("fetch", fetchCover);
    const { unmount } = render(<NotebookDialog userId="user" mode="create" onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Nome do caderno"), {
      target: { value: "Revisão geral" },
    });
    fireEvent.change(screen.getByLabelText("Cor das capas"), { target: { value: "azul" } });
    fireEvent.click(screen.getByRole("radio", { name: "Pediatria" }));
    expect(screen.getByText("Prévia: Pediatria · Azul")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar caderno" }));
    await waitFor(() =>
      expect(saveCard).toHaveBeenCalledExactlyOnceWith(null, "Revisão geral", {
        mime: "image/webp",
        base64,
      }),
    );
    expect(fetchCover).toHaveBeenCalledWith("/notebook-covers/frontal/pediatria-azul.webp");
    unmount();

    useNotebookCover.mockReturnValue({ data: `data:image/webp;base64,${base64}` });
    render(
      <NotebookDialog
        userId="user"
        mode="edit"
        notebook={{
          id: "abc",
          name: "Revisão geral",
          isDefault: false,
          coverRevision: "r1",
          questions: [],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByLabelText("Cor das capas")).toHaveValue("azul");
    expect(screen.getByRole("radio", { name: "Pediatria" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() =>
      expect(saveCard).toHaveBeenLastCalledWith("abc", "Revisão geral", undefined),
    );
  });

  it("salva uma nova capa de Imunologia e reabre com tema e cor selecionados", async () => {
    const bytes = readFileSync("public/notebook-covers/frontal/imunologia-azul.webp");
    const base64 = bytes.toString("base64");
    const fetchCover = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob([Uint8Array.from(bytes)], { type: "image/webp" }),
    });
    vi.stubGlobal("fetch", fetchCover);
    const { unmount } = render(<NotebookDialog userId="user" mode="create" onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Nome do caderno"), {
      target: { value: "Revisão geral" },
    });
    fireEvent.change(screen.getByLabelText("Cor das capas"), { target: { value: "azul" } });
    fireEvent.click(screen.getByRole("radio", { name: "Imunologia" }));
    expect(screen.getByText("Prévia: Imunologia · Azul")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar caderno" }));
    await waitFor(() =>
      expect(saveCard).toHaveBeenCalledExactlyOnceWith(null, "Revisão geral", {
        mime: "image/webp",
        base64,
      }),
    );
    expect(fetchCover).toHaveBeenCalledWith("/notebook-covers/frontal/imunologia-azul.webp");
    unmount();

    useNotebookCover.mockReturnValue({ data: `data:image/webp;base64,${base64}` });
    render(
      <NotebookDialog
        userId="user"
        mode="edit"
        notebook={{
          id: "abc",
          name: "Revisão geral",
          isDefault: false,
          coverRevision: "r1",
          questions: [],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.getByLabelText("Cor das capas")).toHaveValue("azul");
    expect(screen.getByRole("radio", { name: "Imunologia" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() =>
      expect(saveCard).toHaveBeenLastCalledWith("abc", "Revisão geral", undefined),
    );
  });

  it("reusa o corpo de Questões salvas para capas vinho armazenadas", () => {
    const tagged = btoa(
      'imagem anterior XMP 0000<caderno-cover version="1" theme="pediatria" color="vinho"/>',
    );
    const { container } = render(
      <>
        <NotebookCover src={null} variant="gallery" isDefault />
        <NotebookCover src={`data:image/webp;base64,${tagged}`} variant="gallery" />
      </>,
    );
    expect(container.querySelector('[data-cover-symbol="pediatria"]')).toBeInTheDocument();
    const [saved, preset] = Array.from(container.children, (frame) => {
      const copy = frame.cloneNode(true) as HTMLElement;
      const badge = copy.querySelector("[data-default-notebook-cover], [data-cover-symbol]")!;
      if (badge.hasAttribute("data-default-notebook-cover")) {
        badge.removeAttribute("data-default-notebook-cover");
        badge.querySelector("svg")?.remove();
      } else {
        badge.remove();
      }
      return copy.outerHTML;
    });
    expect(preset).toBe(saved);
  });

  it("mantém a biblioteca fora do caderno Questões salvas", () => {
    render(
      <NotebookDialog
        userId="user"
        mode="edit"
        notebook={{
          id: "saved",
          name: "Questões salvas",
          isDefault: true,
          coverRevision: null,
          questions: [],
        }}
        onClose={() => {}}
      />,
    );
    expect(screen.queryByText("Escolher capa")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nome do caderno")).toHaveAttribute("readonly");
  });
});
