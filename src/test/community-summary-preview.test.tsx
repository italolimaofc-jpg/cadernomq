import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/comunidade";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { summaryExcerpt } from "@/lib/summary-content";

const { from, rpc, navigate, errorToast, getExcerpts, routeSearch } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  navigate: vi.fn(),
  errorToast: vi.fn(),
  getExcerpts: vi.fn(),
  routeSearch: { current: {} as Record<string, unknown> },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from,
    rpc: (...args: unknown[]) => {
      const response = Promise.resolve(rpc(...args));
      return Object.assign(response, { abortSignal: () => response });
    },
  },
}));
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "me" } } }) }));
vi.mock("@/lib/summary-excerpts.functions", () => ({ getSummaryExcerpts: getExcerpts }));
vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<typeof import("@tanstack/react-start")>()),
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => navigate,
  useSearch: () => routeSearch.current,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: errorToast } }));

const summaries = [
  {
    id: "s1",
    user_id: "author",
    title: "Resumo de vacinação",
    area: "Pediatria",
    subject: "Vacinação",
    content:
      '<h2>Calendário</h2><p>Uma primeira parte do resumo.</p><table><tr><th>Coluna</th><td>Dado completo</td></tr></table><img src="/figura.png" alt="Esquema"><script>conteúdo inseguro</script>',
  },
  {
    id: "s2",
    user_id: "author",
    title: "Outro resumo",
    area: "Cirurgia",
    subject: "Revisão",
    content: "<p>Segundo texto.</p>",
  },
].map((row, i) => ({
  ...row,
  is_public: true,
  updated_at: "2026-01-01T00:00:00Z",
  created_at: i ? "2026-01-01T00:00:00Z" : "2026-01-02T00:00:00Z",
}));
let catalog = summaries;
let failDetail = false;
const projections = vi.fn();
const decks = [
  {
    id: "d1",
    user_id: "author",
    name: "Baralho público",
    area: "Pediatria",
    subject: "Vacinação",
    copies_count: 0,
    description: "Estudo",
  },
];
const publicFilter = vi.fn();
function copyCalls() {
  return rpc.mock.calls.filter(([name]) => name === "fork_summary" || name === "fork_deck");
}

beforeEach(() => {
  vi.clearAllMocks();
  routeSearch.current = {};
  rpc.mockImplementation(async (name: string) =>
    name === "community_authors_v2"
      ? { data: [{ id: "author", display_name: "Ana" }], error: null }
      : { data: "copy", error: null },
  );
  catalog = summaries;
  failDetail = false;
  getExcerpts.mockImplementation(
    async ({ data }: { data: { ids: string[]; publicOnly: boolean } }) =>
      catalog
        .filter((row) => row.is_public && data.ids.includes(row.id))
        .map((row) => ({
          id: row.id,
          updated_at: row.updated_at,
          excerpt: summaryExcerpt(row.content),
        })),
  );
  from.mockImplementation((table: string) => {
    let id: string;
    let fields: string;
    const chain = {
      select: (selected: string) => {
        fields = selected;
        projections(table, selected);
        return chain;
      },
      eq: (column: string, value: string) => {
        publicFilter(table, column, value);
        if (column === "id") id = value;
        return chain;
      },
      order: () => chain,
      range: () => chain,
      abortSignal: () => chain,
      limit: () => chain,
      maybeSingle: async () =>
        failDetail
          ? { data: null, error: new Error("Indisponível") }
          : { data: catalog.find((row) => row.id === id), error: null },
      then: (resolve: (result: unknown) => void) =>
        resolve({
          data:
            table === "summaries"
              ? catalog.map(({ content, ...row }) =>
                  fields.split(",").includes("content") ? { ...row, content } : row,
                )
              : decks,
          error: null,
        }),
    };
    return chain;
  });
});
afterEach(cleanup);

async function show() {
  const Page = Route.options.component!;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  return screen.findByRole("button", { name: "Ver prévia de Resumo de vacinação" });
}

it("lê o resumo público inteiro, com tabela e imagem, sem copiar e sem perder os filtros", async () => {
  await show();
  expect(projections).toHaveBeenCalledWith("summaries", expect.not.stringContaining("content"));
  fireEvent.change(screen.getByRole("textbox", { name: "Buscar na comunidade" }), {
    target: { value: "vacinação" },
  });
  await waitFor(() => expect(screen.queryByText("Outro resumo")).not.toBeInTheDocument());
  const trigger = await screen.findByRole("button", { name: "Ver prévia de Resumo de vacinação" });
  fireEvent.click(trigger);
  expect(publicFilter).toHaveBeenCalledWith("summaries", "id", "s1");
  expect(publicFilter).toHaveBeenCalledWith("summaries", "is_public", true);
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  expect(within(dialog).getByText(/Prévia · Ana/)).toBeVisible();
  expect(await within(dialog).findByRole("heading", { name: "Calendário" })).toBeVisible();
  expect(within(dialog).getByRole("table")).toHaveTextContent("Dado completo");
  expect(within(dialog).queryByText("conteúdo inseguro")).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Abrir imagem 1 em tela cheia" }));
  const gallery = screen.getByRole("dialog", { name: "Imagens do resumo" });
  expect(within(gallery).getByRole("img", { name: "Esquema" })).toBeVisible();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "Resumo de vacinação" })).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Fechar resumo" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole("textbox", { name: "Buscar na comunidade" })).toHaveValue("vacinação");
  expect(screen.queryByText("Outro resumo")).not.toBeInTheDocument();
  expect(copyCalls()).toHaveLength(0);
  expect(navigate).not.toHaveBeenCalled();
});

it("copia uma só vez, apenas com o botão da prévia, e abre a aba Resumo", async () => {
  let finish!: (result: { data: string; error: null }) => void;
  rpc.mockImplementation((name: string) =>
    name === "fork_summary"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve({ data: [{ id: "author", display_name: "Ana" }], error: null }),
  );
  fireEvent.click(await show());
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  const copy = await within(dialog).findByRole("button", { name: "Copiar para meu caderno" });
  fireEvent.click(copy);
  fireEvent.click(copy);
  expect(copy).toBeDisabled();
  expect(copyCalls()).toEqual([["fork_summary", { p_summary_id: "s1" }]]);
  await act(async () => finish({ data: "copy", error: null }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({ to: "/area-estudo", search: { tab: "resumo" } }),
  );
});

it("mantém a prévia se a cópia falhar e não adiciona prévia a baralhos", async () => {
  rpc.mockImplementation(async (name: string) =>
    name === "fork_summary"
      ? { error: new Error("Indisponível") }
      : { data: [{ id: "author", display_name: "Ana" }], error: null },
  );
  fireEvent.click(await show());
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  fireEvent.click(await within(dialog).findByRole("button", { name: "Copiar para meu caderno" }));
  await waitFor(() => expect(errorToast).toHaveBeenCalled());
  expect(dialog).toBeVisible();
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Fechar resumo" }));
  fireEvent.click(screen.getByRole("tab", { name: "Flashcards · Baralhos da Comunidade" }));
  expect(await screen.findByRole("heading", { name: "Baralho público" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Ver prévia/ })).not.toBeInTheDocument();
});

it("busca no trecho fora da página inicial e mantém filtros do catálogo inteiro", async () => {
  const seed = summaries[0]!;
  catalog = [
    ...summaries,
    ...Array.from({ length: 25 }, (_, i) => ({
      ...seed,
      id: "extra-" + i,
      title: "Resumo " + i,
      created_at: "2026-01-03T00:00:00Z",
    })),
    {
      ...seed,
      id: "old",
      title: "Resumo antigo",
      area: "Neurologia",
      subject: "Sono",
      created_at: "2025-01-01T00:00:00Z",
      content: "<p>Marcador <strong>exclusivo</strong> depois da primeira página.</p>",
    },
    {
      ...seed,
      id: "private",
      title: "Privado",
      is_public: false,
      content: "<p>Marcador exclusivo privado.</p>",
    },
  ];
  const Page = Route.options.component!;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("option", { name: "Neurologia" })).toBeInTheDocument();
  expect(screen.queryByText("Resumo antigo")).not.toBeInTheDocument();
  await waitFor(() => expect(getExcerpts).toHaveBeenCalledTimes(1));
  expect(getExcerpts.mock.calls[0]?.[0].data.ids).toHaveLength(25);
  fireEvent.change(screen.getByRole("textbox", { name: "Buscar na comunidade" }), {
    target: { value: "marcador exclusivo" },
  });
  expect(await screen.findByRole("heading", { name: "Resumo antigo" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Privado" })).not.toBeInTheDocument();
  expect(getExcerpts.mock.calls.flatMap(([arg]) => arg.data.ids)).not.toContain("private");
  fireEvent.change(screen.getByRole("combobox", { name: "Área" }), {
    target: { value: "Neurologia" },
  });
  expect(screen.getByRole("option", { name: "Sono" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Resumo antigo" })).toBeVisible();
  expect(
    getExcerpts.mock.calls.flatMap(([arg]) => arg.data.ids).filter((id) => id === "old"),
  ).toHaveLength(1);
});

it("sinaliza a falha de leitura e permite tentar novamente sem copiar", async () => {
  failDetail = true;
  fireEvent.click(await show());
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Não foi possível abrir o resumo",
  );
  failDetail = false;
  fireEvent.click(within(dialog).getByRole("button", { name: "Tentar novamente" }));
  expect(await within(dialog).findByRole("heading", { name: "Calendário" })).toBeVisible();
  expect(copyCalls()).toHaveLength(0);
});

it("não carrega o catálogo de resumos ao abrir diretamente os baralhos", async () => {
  routeSearch.current = { deckTab: true };
  const Page = Route.options.component!;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("heading", { name: "Baralho público" })).toBeVisible();
  expect(projections.mock.calls.some(([table]) => table === "summaries")).toBe(false);
});

it("mantém as cinco abas da Comunidade numa barra segmentada", async () => {
  await show();
  const bar = screen.getByRole("tablist", { name: "Materiais da comunidade" });
  expect(bar).toHaveClass("community-section-tabs");
  expect(within(bar).getAllByRole("tab")).toHaveLength(5);
  expect(within(bar).getByRole("tab", { name: "Resumos da Comunidade" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});
