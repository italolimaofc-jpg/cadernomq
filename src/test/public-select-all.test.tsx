import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePublicSearch } from "@/lib/public-query";
import { Route } from "@/routes/banco-publico";

const state = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  isAdmin: false,
  total: 26,
  ready: true,
  placeholder: false,
  navigation: vi.fn(),
  userId: "u1",
  fetch: vi.fn(),
  navigate: vi.fn(),
  save: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/simulado">{children}</a>,
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => state.search,
    useNavigate: () => state.navigate,
  }),
}));
vi.mock("@/lib/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/store")>()),
  useSession: () => ({ session: { user: { id: state.userId } } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/public-bank", () => ({
  fetchAllPublicSelectionIds: state.fetch,
  usePublicNavigation: state.navigation,
  usePublicBank: () => ({
    ready: state.ready,
    isPlaceholderData: state.placeholder,
    isAdmin: state.isAdmin,
    total: state.total,
    meta: [],
    attempts: {},
    questions: [
      {
        id: state.search["page"] === 0 ? "first" : "last",
        statement: "Enunciado de teste",
        tags: [],
        area: "Pediatria",
        subject: "Asma",
      },
    ],
  }),
}));
vi.mock("@/lib/notebooks", () => ({
  useNotebookGallery: () => ({
    data: [{ id: "my-notebook", name: "Questões salvas", isDefault: true }],
  }),
}));
vi.mock("@/lib/notebook-batch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/notebook-batch")>()),
  useNotebookBatchFacets: () => ({}),
  useNotebookBatchPreview: () => ({
    data: { total: 26, selected: 3, existing: 0, rows: [], token: "snapshot" },
  }),
  useApplyNotebookBatch: () => state.save,
}));
vi.mock("@/components/SwipeList", () => ({
  SwipeList: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/QuestionCard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/QuestionCard")>()),
  QuestionCard: ({ selected }: { selected: boolean }) => (
    <input type="checkbox" checked={selected} readOnly aria-label="Questão" />
  ),
}));
vi.mock("@/components/JsonImporter", () => ({ JsonImporter: ({ presentation }: { presentation?: string }) => <div data-testid="public-importer" data-presentation={presentation} /> }));
vi.mock("@/components/PublicTagPicker", () => ({ PublicTagPicker: () => null }));
vi.mock("@/components/SaveQuestionToNotebook", () => ({ SaveQuestionToNotebook: () => null }));
vi.mock("@/components/DuplicateChecker", () => ({ DuplicateChecker: ({ presentation }: { presentation?: string }) => <div data-testid="public-duplicates" data-presentation={presentation} /> }));

describe("Selecionar todos no Banco Público", () => {
  const Page = Route.options.component!;
  beforeEach(() => {
    state.search = parsePublicSearch({ area: ["Pediatria"], subject: ["Asma"] });
    state.isAdmin = false;
    state.total = 26;
    state.ready = true;
    state.placeholder = false;
    state.navigation.mockReset().mockReturnValue({ data: [], isError: true });
    state.userId = "u1";
    state.fetch.mockReset().mockResolvedValue(["first", "middle", "last"]);
    state.save.mockReset().mockResolvedValue({ affected: 3 });
  });
  afterEach(cleanup);

  it("oculta a navegação e desabilita a consulta com 50 mil questões ou mais", () => {
    state.total = 101_723;
    const { rerender } = render(<Page />);
    expect(screen.queryByRole("heading", { name: "Questões filtradas" })).not.toBeInTheDocument();
    expect(state.navigation.mock.lastCall?.[2]).toBe(false);

    state.total = 49_999;
    state.placeholder = true;
    rerender(<Page />);
    expect(screen.queryByRole("heading", { name: "Questões filtradas" })).not.toBeInTheDocument();
    expect(state.navigation.mock.lastCall?.[2]).toBe(false);

    state.placeholder = false;
    rerender(<Page />);
    expect(screen.getByRole("heading", { name: "Questões filtradas" })).toBeInTheDocument();
    expect(state.navigation.mock.lastCall?.[2]).toBe(true);

    state.total = 50_000;
    rerender(<Page />);
    expect(screen.queryByRole("heading", { name: "Questões filtradas" })).not.toBeInTheDocument();
    expect(state.navigation.mock.lastCall?.[2]).toBe(false);
    expect(screen.getByRole("checkbox", { name: "Questão" })).toBeInTheDocument();
  });

  it("não carrega o índice enquanto o total ainda é desconhecido", () => {
    state.total = 0;
    state.ready = false;
    render(<Page />);
    expect(state.navigation.mock.lastCall?.[2]).toBe(false);
    expect(screen.queryByRole("heading", { name: "Questões filtradas" })).not.toBeInTheDocument();
  });

  it("inclui resultados de outras páginas e salva no caderno sem ações de admin", async () => {
    const { rerender } = render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Selecionar desta página (1)" }));
    expect(screen.getByText("1 questão selecionada")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Selecionar todos (26)" }));
    });
    expect(state.fetch).toHaveBeenCalledWith(state.search, "u1", expect.any(AbortSignal));
    expect(screen.getByText("3 questões selecionadas")).toBeInTheDocument();
    state.search = { ...state.search, page: 1 };
    rerender(<Page />);
    expect(screen.getByRole("checkbox", { name: "Questão" })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Excluir do banco" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Nova área" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar em caderno" }));
    const dialog = screen.getByRole("dialog", { name: "Salvar em caderno" });
    expect(dialog).toHaveTextContent("Selecionadas 3");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Adicionar 3 questões" }));
    });
    expect(state.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        notebookId: "my-notebook",
        selection: { mode: "manual", keys: ["public:first", "public:middle", "public:last"] },
      }),
    );
  });

  it("acumula a seleção manual das páginas visitadas", () => {
    const { rerender } = render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Selecionar desta página (1)" }));
    state.search = { ...state.search, page: 1 };
    rerender(<Page />);
    expect(screen.getByText("1 questão selecionada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Selecionar desta página (1)" }));
    expect(screen.getByText("2 questões selecionadas")).toBeInTheDocument();
    state.search = { ...state.search, page: 0 };
    rerender(<Page />);
    expect(screen.getByRole("checkbox", { name: "Questão" })).toBeChecked();
  });

  it("descarta uma resposta atrasada se os filtros mudarem", async () => {
    let finish!: (ids: string[]) => void;
    state.fetch.mockReturnValue(
      new Promise<string[]>((resolve) => {
        finish = resolve;
      }),
    );
    const { rerender } = render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Selecionar todos (26)" }));
    const signal = state.fetch.mock.calls[0]?.[2] as AbortSignal;
    state.search = { ...state.search, subject: ["Bronquiolite"] };
    rerender(<Page />);
    expect(signal.aborted).toBe(true);
    await act(async () => {
      finish(["first"]);
    });
    expect(screen.queryByRole("button", { name: "Salvar em caderno" })).not.toBeInTheDocument();
  });

  it("restringe o novo painel administrativo ao administrador", () => {
    const { rerender, container } = render(<Page />);
    expect(container.querySelector(".public-admin-tools")).toBeNull();
    expect(screen.queryByTestId("public-importer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("public-duplicates")).not.toBeInTheDocument();
    state.isAdmin = true;
    rerender(<Page />);
    const panel = container.querySelector<HTMLDetailsElement>(".public-admin-tools");
    expect(panel).not.toBeNull();
    panel!.open = true;
    expect(screen.getByRole("button", { name: "Adicionar questão" })).toBeInTheDocument();
    expect(screen.getByTestId("public-importer")).toHaveAttribute("data-presentation", "admin");
    expect(screen.getByTestId("public-duplicates")).toHaveAttribute("data-presentation", "admin");
    state.isAdmin = false;
    rerender(<Page />);
    expect(container.querySelector(".public-admin-tools")).toBeNull();
  });

  it("mantém o fluxo original de administradores", () => {
    state.isAdmin = true;
    render(<Page />);
    expect(screen.queryByRole("button", { name: /Selecionar todos/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Selecionar desta página (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Editar em lote" }));
    expect(screen.getByRole("textbox", { name: "Nova área" })).toBeInTheDocument();
  });
});
