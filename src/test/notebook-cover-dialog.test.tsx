import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotebookCover } from "@/components/NotebookCover";
import { NotebookDialog } from "@/components/NotebookDialog";

const { saveCard, useNotebookCover } = vi.hoisted(() => ({ saveCard: vi.fn(), useNotebookCover: vi.fn() }));
vi.mock("@/lib/notebooks", () => ({
  useNotebookActions: () => ({ saveCard }),
  useNotebookCover,
}));

const png = () => new File(["png"], "clipboard.png", { type: "image/png" });

describe("capas dos cadernos", () => {
  beforeEach(() => {
    useNotebookCover.mockReset().mockReturnValue({});
    saveCard.mockReset().mockResolvedValue("id");
    vi.stubGlobal("URL", Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => "blob:cover-preview"),
      revokeObjectURL: vi.fn(),
    }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("mostra o disquete apenas na variante padrão e não substitui uma capa pessoal", () => {
    const { container, rerender } = render(<NotebookCover src={null} isDefault />);
    expect(container.querySelector("[data-default-notebook-cover] .lucide-save")).toBeInTheDocument();
    rerender(<NotebookCover src={null} />);
    expect(container.querySelector("[data-default-notebook-cover]")).not.toBeInTheDocument();
    rerender(<NotebookCover src="data:image/png;base64,cG5n" isDefault />);
    expect(container.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,cG5n");
    expect(container.querySelector("[data-default-notebook-cover]")).not.toBeInTheDocument();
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
    expect(dialog.querySelector("img")).toHaveAttribute("src", "blob:cover-preview");
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar caderno" }));
    await waitFor(() => expect(saveCard).toHaveBeenCalledExactlyOnceWith(null, "Pediatria", { mime: "image/png", base64: "cG5n" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("aceita itens de imagem quando a lista de arquivos vem vazia, sem capturar colagem de texto no nome", () => {
    render(<NotebookDialog userId="user" mode="create" onClose={() => {}} />);
    const name = screen.getByLabelText("Nome do caderno");
    expect(fireEvent.paste(name, { clipboardData: { files: [], items: [{ kind: "string", type: "text/plain" }] } })).toBe(true);
    fireEvent.paste(name, { clipboardData: { files: [], items: [{ kind: "file", type: "image/png", getAsFile: png }] } });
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
      expect(screen.getByRole("dialog").querySelector("img")).toHaveAttribute("src", "blob:cover-preview");
    }
  });
});
