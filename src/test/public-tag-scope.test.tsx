import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { collectPublicTagOptions, publicTagKey } from "@/lib/public-tags";

const fetchMock = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://db.example.org", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchMock },
  }) };
});
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "user" } } }) }));

const rows = [
  { area: "Pediatria", subject: "Asma", tags: ["Crise asmática grave", "Corticoide sistêmico"] },
  { area: "Pediatria", subject: "Imunização", tags: ["Vacinas de rotina"] },
  { area: "Clínica Médica", subject: "Asma", tags: ["Asma ocupacional"] },
];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const requests = () => fetchMock.mock.calls.map(([url,init]) => ({
  path: new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url).pathname,
  body: JSON.parse(String(init?.body)),
}));
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_input, init) => {
    const { p_search, p_limit, p_areas, p_subjects, p_excluded } = JSON.parse(String(init?.body));
    const options = rows.filter(row => (!p_areas.length || p_areas.includes(row.area)) &&
      (!p_subjects.length || p_subjects.includes(row.subject))).flatMap(row => row.tags)
      .map(label => ({ label, key: publicTagKey(label) }))
      .filter(tag => tag.key.includes(p_search) && !p_excluded.includes(tag.key))
      .sort((a,b) => Number(b.key.startsWith(p_search))-Number(a.key.startsWith(p_search)) || (a.key < b.key ? -1 : 1));
    return json(options.slice(0,p_limit));
  });
});
afterEach(cleanup);

function setup(props: Partial<React.ComponentProps<typeof PublicTagPicker>>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const onChange = vi.fn();
  function view(current: typeof props) {
    return <QueryClientProvider client={client}><PublicTagPicker tags={[]} onChange={onChange} {...current} /></QueryClientProvider>;
  }
  const result = render(view(props));
  return { ...result, onChange, scope: (current: typeof props) => result.rerender(view(current)) };
}
describe("sugestão de tags no Banco Público", () => {
  it("consulta somente área e assunto selecionados e envia texto normalizado", async () => {
    const { onChange } = setup({ areas: ["Pediatria"], subjects: ["Asma"] });
    const input = screen.getByRole("textbox", { name: "Filtrar por tags" });
    fireEvent.focus(input);
    expect(await screen.findByRole("button", { name: "Crise asmática grave" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vacinas de rotina" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Asma ocupacional" })).not.toBeInTheDocument();
    expect(requests()).toEqual([{path:"/rest/v1/rpc/search_public_tags_scoped",
      body:{p_search:"",p_limit:12,p_areas:["Pediatria"],p_subjects:["Asma"],p_excluded:[]}}]);
    fireEvent.change(input, { target: { value: "asmática" } });
    await waitFor(() => expect(requests()[1]?.body.p_search).toBe("asmatica"));
    expect(await screen.findByRole("button",{name:"Crise asmática grave"})).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Corticoide sistêmico" })).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["Crise asmática grave"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("muda a busca ao trocar de escopo e não mostra sugestões de outro escopo", async () => {
    const { scope } = setup({ areas: ["Pediatria"] });
    fireEvent.focus(screen.getByRole("textbox"));
    expect(await screen.findByRole("button", { name: "Vacinas de rotina" })).toBeInTheDocument();
    scope({ subjects: ["Asma"] });
    expect(screen.queryByRole("button", { name: "Vacinas de rotina" })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Asma ocupacional" })).toBeInTheDocument();
    expect(requests()[1]?.body.p_areas).toEqual([]);
    expect(requests()[1]?.body.p_subjects).toEqual(["Asma"]);
    scope({ areas: ["Pediatria"], subjects: ["Inexistente"] });
    expect(await screen.findByText("Nenhuma tag encontrada para esta seleção.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sugestões de tags" })).not.toBeInTheDocument();
  });

  it("mantém sugestões globais no editor de questão e exclui selecionadas no servidor", async () => {
    setup({ editable: true, areas: ["Pediatria"], subjects: ["Imunização"], tags:["Corticoide sistêmico"] });
    fireEvent.focus(screen.getByRole("textbox", { name: "Tags oficiais" }));
    expect(await screen.findByRole("button", { name: "Asma ocupacional" })).toBeInTheDocument();
    expect(requests()[0]?.body).toEqual({p_search:"",p_limit:12,p_areas:[],p_subjects:[],p_excluded:["corticoide sistemico"]});
  });

  it("preserva a função utilitária legada de deduplicação", async () => {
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
