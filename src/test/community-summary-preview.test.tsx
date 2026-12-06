import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/comunidade";

const { from, rpc, navigate, errorToast } = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), navigate: vi.fn(), errorToast: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc } }));
vi.mock("@tanstack/react-router", async original => ({
  ...(await original<typeof import("@tanstack/react-router")>()), useNavigate: () => navigate,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: errorToast } }));

const summaries = [
  { id: "s1", user_id: "author", title: "Resumo de vacinação", area: "Pediatria", subject: "Vacinação",
    content: '<h2>Calendário</h2><p>Uma primeira parte do resumo.</p><table><tr><th>Coluna</th><td>Dado completo</td></tr></table><img src="/figura.png" alt="Esquema"><script>conteúdo inseguro</script>' },
  { id: "s2", user_id: "author", title: "Outro resumo", area: "Cirurgia", subject: "Revisão", content: "<p>Segundo texto.</p>" },
];
const decks = [{ id: "d1", user_id: "author", name: "Baralho público", area: "Pediatria", subject: "Vacinação", copies_count: 0, description: "Estudo" }];
const publicFilter = vi.fn();
function copyCalls() { return rpc.mock.calls.filter(([name]) => name === "fork_summary" || name === "fork_deck"); }

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation(async (name: string) =>
    name === "community_authors" ? { data: [{ id: "author", display_name: "Ana" }], error: null } : { data: "copy", error: null });
  from.mockImplementation((table: string) => {
    const chain = {
      select: () => chain,
      eq: (...args: unknown[]) => { publicFilter(table, ...args); return chain; },
      order: () => chain,
      limit: async () => ({ data: table === "summaries" ? summaries : decks, error: null }),
    };
    return chain;
  });
});
afterEach(cleanup);

async function show() {
  const Page = Route.options.component!;
  render(<Page />);
  return screen.findByRole("button", { name: "Ver prévia de Resumo de vacinação" });
}

it("lê o resumo público inteiro, com tabela e imagem, sem copiar e sem perder os filtros", async () => {
  const trigger = await show();
  expect(publicFilter).toHaveBeenCalledWith("summaries", "is_public", true);
  fireEvent.change(screen.getByRole("textbox", { name: "Buscar na comunidade" }), { target: { value: "vacinação" } });
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  expect(within(dialog).getByText(/Prévia · Ana/)).toBeVisible();
  expect(within(dialog).getByRole("heading", { name: "Calendário" })).toBeVisible();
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
  rpc.mockImplementation((name: string) => name === "fork_summary"
    ? new Promise(resolve => { finish = resolve; })
    : Promise.resolve({ data: [{ id: "author", display_name: "Ana" }], error: null }));
  fireEvent.click(await show());
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  const copy = within(dialog).getByRole("button", { name: "Copiar para meu caderno" });
  fireEvent.click(copy);
  fireEvent.click(copy);
  expect(copy).toBeDisabled();
  expect(copyCalls()).toEqual([["fork_summary", { p_summary_id: "s1" }]]);
  await act(async () => finish({ data: "copy", error: null }));
  expect(navigate).toHaveBeenCalledWith({ to: "/area-estudo", search: { tab: "resumo" } });
});

it("mantém a prévia se a cópia falhar e não adiciona prévia a baralhos", async () => {
  rpc.mockImplementation(async (name: string) => name === "fork_summary" ? { error: new Error("Indisponível") }
    : { data: [{ id: "author", display_name: "Ana" }], error: null });
  fireEvent.click(await show());
  const dialog = screen.getByRole("dialog", { name: "Resumo de vacinação" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Copiar para meu caderno" }));
  await waitFor(() => expect(errorToast).toHaveBeenCalled());
  expect(dialog).toBeVisible();
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Fechar resumo" }));
  fireEvent.click(screen.getByRole("tab", { name: "Baralhos da Comunidade" }));
  expect(screen.getByRole("heading", { name: "Baralho público" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Ver prévia/ })).not.toBeInTheDocument();
});
