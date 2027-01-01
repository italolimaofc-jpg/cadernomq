import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotebookCards } from "@/routes/caderno";
import type { NotebookSummary } from "@/lib/notebooks";

const { saveCard, navigateNotebook } = vi.hoisted(() => ({ saveCard: vi.fn(), navigateNotebook: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/caderno/fixture" onClick={event => {event.preventDefault();navigateNotebook();}}>{children}</a>,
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
  beforeEach(() => { localStorage.clear(); navigateNotebook.mockClear(); saveCard.mockReset().mockResolvedValue("fixture"); });
  afterEach(cleanup);
  it("abre o editor completo pelo lápis e salva o nome do caderno certo", async () => {
    render(<NotebookCards uid="test-owner" notebooks={[notebook]} />);
    const edit = screen.getByRole("button", { name:"Editar caderno Caderno de teste" });
    expect(edit).toBeVisible();
    expect(edit).toHaveClass("notebook-card-edit", "z-30", "size-11", "pointer-events-auto");
    fireEvent.click(edit);
    expect(navigateNotebook).not.toHaveBeenCalled();
    const dialog=screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name:"Editar caderno" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nome do caderno")).toHaveValue("Caderno de teste");
    expect(screen.queryByRole("heading", { name:"Ícone do caderno" })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Nome do caderno"),{target:{value:"Nome atualizado"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Salvar alterações"}));
    await waitFor(()=>expect(saveCard).toHaveBeenCalledWith("fixture","Nome atualizado",undefined));
  });
  it("mostra somente a edição completa e não exibe a ação de ícone", () => {
    localStorage.setItem("caderno:study-icons:v1:test-owner", JSON.stringify({"notebook:fixture":"heart"}));
    render(<NotebookCards uid="test-owner" notebooks={[notebook]} />);
    expect(screen.queryByRole("button", { name: /Alterar ícone do caderno/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name:"Editar caderno Caderno de teste" })).toBeInTheDocument();
    expect(localStorage.getItem("caderno:study-icons:v1:test-owner")).toContain("notebook:fixture");
    expect(saveCard).not.toHaveBeenCalled();
  });
});
