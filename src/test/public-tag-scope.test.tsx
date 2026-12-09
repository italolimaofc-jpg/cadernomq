import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { collectPublicTagOptions } from "@/lib/public-tags";

const fetchMock = vi.hoisted(() => vi.fn<typeof fetch>());

vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("https://db.example.org", "fixture-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchMock },
    }),
  };
});
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "user" } } }) }));

const rows = [
  { id: "a", area: "Pediatria", subject: "Asma", tags: ["Crise asmática grave", "Corticoide sistêmico"] },
  { id: "b", area: "Pediatria", subject: "Imunização", tags: ["Vacinas de rotina"] },
  { id: "c", area: "Clínica Médica", subject: "Asma", tags: ["Asma ocupacional"] },
];
const json = (body: unknown) => new Response(JSON.stringify(body), {
  headers: { "Content-Type": "application/json" },
});
const requests = () => fetchMock.mock.calls.map(([url]) =>
  new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname.endsWith("/rpc/search_public_tags")) {
      return json([{ key: "asma ocupacional", label: "Asma ocupacional" }]);
    }
    const inScope = (field: "area" | "subject", value: string) => {
      const filter = url.searchParams.get(field);
      return filter === null || filter.slice(4, -1).split(",").includes(value);
    };
    return json(rows.filter(row => inScope("area", row.area) && inScope("subject", row.subject)));
  });
});
afterEach(cleanup);

function setup(props: Partial<React.ComponentProps<typeof PublicTagPicker>>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const onChange = vi.fn();
  function view(current: typeof props) {
    return (
      <QueryClientProvider client={client}>
        <PublicTagPicker tags={[]} onChange={onChange} {...current} />
      </QueryClientProvider>
    );
  }
  const result = render(view(props));
  return { ...result, onChange, scope: (current: typeof props) => result.rerender(view(current)) };
}

describe("sugestão de tags no Banco Público", () => {
  it("usa somente área e assunto selecionados, sem consultar o catálogo global", async () => {
    const { onChange } = setup({ areas: ["Pediatria"], subjects: ["Asma"] });
    const input = screen.getByRole("textbox", { name: "Filtrar por tags" });
    fireEvent.focus(input);
    expect(await screen.findByRole("button", { name: "Crise asmática grave" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vacinas de rotina" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asma ocupacional" })).not.toBeInTheDocument();
    expect(requests().map(url => Object.fromEntries(url.searchParams))).toEqual([{
      select: "id,tags", tags: "not.eq.{}", order: "id.asc", limit: "500",
      area: "in.(Pediatria)", subject: "in.(Asma)",
    }]);

    fireEvent.change(input, { target: { value: "asmatica" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Corticoide sistêmico" })).not.toBeInTheDocument());
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["Crise asmática grave"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("muda a busca ao trocar de escopo e não mostra sugestões de outro escopo", async () => {
    const { scope } = setup({ areas: ["Pediatria"] });
    fireEvent.focus(screen.getByRole("textbox"));
    expect(await screen.findByRole("button", { name: "Vacinas de rotina" })).toBeInTheDocument();
    scope({ subjects: ["Asma"] });
    expect(screen.queryByRole("button", { name: "Vacinas de rotina" })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Asma ocupacional" })).toBeInTheDocument();
    expect(requests()[1]?.searchParams.get("area")).toBeNull();
    expect(requests()[1]?.searchParams.get("subject")).toBe("in.(Asma)");
    scope({ areas: ["Pediatria"], subjects: ["Inexistente"] });
    expect(await screen.findByText("Nenhuma tag encontrada para esta seleção.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sugestões de tags" })).not.toBeInTheDocument();
  });

  it("mantém sugestões globais no editor de questão", async () => {
    setup({ editable: true, areas: ["Pediatria"], subjects: ["Imunização"] });
    fireEvent.focus(screen.getByRole("textbox", { name: "Tags oficiais" }));
    expect(await screen.findByRole("button", { name: "Asma ocupacional" })).toBeInTheDocument();
    expect(requests()[0]?.pathname).toBe("/rest/v1/rpc/search_public_tags");
  });

  it("busca páginas adicionais e deduplica grafias por chave canônica", async () => {
    const page = vi.fn(async (after?: string) => !after
      ? [{ id: "001", tags: ["Ácido fólico"] }, { id: "002", tags: ["ácido fólico"] }]
      : [{ id: "003", tags: ["Pré-natal"] }]);
    expect(await collectPublicTagOptions(page, 2)).toEqual([
      { key: "acido folico", label: "Ácido fólico" },
      { key: "pre-natal", label: "Pré-natal" },
    ]);
    expect(page.mock.calls).toEqual([[undefined], ["002"]]);
  });
});
