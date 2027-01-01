import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotebookCards } from "@/routes/caderno";
import type { NotebookSummary } from "@/lib/notebooks";

const { saveCard } = vi.hoisted(() => ({ saveCard: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/caderno/fixture">{children}</a>,
  useElementScrollRestoration: () => undefined,
}));
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "test-owner" } } }) }));
vi.mock("@/lib/notebooks", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/notebooks")>(),
  useNotebookActions: () => ({ saveCard }),
  useNotebookCover: () => ({ data: null, isLoading: false }),
}));
const notebook: NotebookSummary = {
  id: "fixture", name: "Caderno de teste", coverRevision: null, isDefault: false, questionCount: 221,
};
describe("ações do cartão de caderno", () => {
  beforeEach(() => { localStorage.clear(); saveCard.mockReset().mockResolvedValue("fixture"); });
  afterEach(cleanup);
  it("abre o editor completo pelo lápis e salva o nome do caderno certo", async () => {
    render(<NotebookCards uid="test-owner" notebooks={[notebook]} />);
    fireEvent.click(screen.getByRole("button", { name:"Editar caderno Caderno de teste" }));
    const dialog=screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name:"Editar caderno" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nome do caderno")).toHaveValue("Caderno de teste");
    expect(screen.queryByRole("heading", { name:"Ícone do caderno" })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Nome do caderno"),{target:{value:"Nome atualizado"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Salvar alterações"}));
    await waitFor(()=>expect(saveCard).toHaveBeenCalledWith("fixture","Nome atualizado",undefined));
  });
  it("mantém a personalização de ícone em uma ação independente", async () => {
    render(<NotebookCards uid="test-owner" notebooks={[notebook]} />);
    fireEvent.click(screen.getByRole("button", { name:"Alterar ícone do caderno Caderno de teste" }));
    expect(screen.getByRole("heading",{name:"Ícone do caderno"})).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome do caderno")).not.toBeInTheDocument();
    expect(saveCard).not.toHaveBeenCalled();
  });
});
