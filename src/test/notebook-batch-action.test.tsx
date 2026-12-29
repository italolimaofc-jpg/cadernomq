import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { NotebookBatchDialog } from "@/components/NotebookBatchDialog";
import { handleNativeBack } from "@/lib/native-back";
import { PublicBulkBar } from "@/components/PublicBulkBar";
import { batchFilters, publicNotebookFilters, privateNotebookFilters } from "@/lib/notebook-batch";
import { parsePublicSearch } from "@/lib/public-query";

const { rpc, platform } = vi.hoisted(() => ({ rpc: vi.fn(), platform: { native: false } }));
vi.mock("@/lib/store", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/store")>()),
  useSession: () => ({ session: { user: { id: "user" } } }),
}));
vi.mock("@/lib/platform", () => ({ get isNativeShell() { return platform.native; } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (name: string, args: object) => {
    const result = Promise.resolve(rpc(name, args));
    return Object.assign(result, { abortSignal: () => result });
  } },
}));

const notebooks = [
  { id: "default", name: "Questões salvas", isDefault: true, coverRevision: null, questionCount: 1 },
  { id: "review", name: "Pediatria", isDefault: false, coverRevision: null, questionCount: 0 },
];
const facets = {
  areas: ["Clínica", "Pediatria"],
  subjects: [{ area: "Clínica", subject: "Asma" }, { area: "Pediatria", subject: "Vacinação" }],
  institutions: ["UFPE"], years: [2024, 2025], difficulties: ["Fácil"], tags: ["Respiração"], sources: ["Prova.pdf"],
};
type PreviewArgs = {
  p_remove: boolean; p_page: number; p_notebook_id: string | null;
  p_selection: { mode: string; keys: string[]; quantity?: number };
  p_filters: { banks?: ("public" | "private")[] };
};
function fixturePreview(args: PreviewArgs) {
  const total = args.p_remove ? 2 : 44;
  const bank = args.p_filters.banks?.[0] ?? "public";
  const start = args.p_page * 20;
  const rows = Array.from({ length: Math.min(20, Math.max(0, total - start)) }, (_, offset) => {
    const index = start + offset;
    const id = index === 0 ? "a" : index === 1 ? "b" : String(index);
    const listed = args.p_selection.keys.includes(bank + ":" + id);
    return {
      bank, id, area: "Clínica", subject: "Asma", institution: null, year: 2025, source: null,
      progress: "unanswered", existing: args.p_remove || (args.p_notebook_id === "default" && id === "a"),
      selected: args.p_selection.mode === "all" ? !listed : args.p_selection.mode === "manual" ? listed
        : index < (args.p_selection.quantity ?? 0),
      excerpt: "Questão " + (index + 1),
    };
  });
  const selected = args.p_selection.mode === "all" ? total - args.p_selection.keys.length
    : args.p_selection.mode === "manual" ? args.p_selection.keys.length : Math.min(total, args.p_selection.quantity ?? 0);
  const existing = args.p_remove ? selected : Number(args.p_notebook_id === "default" && (
    args.p_selection.mode === "all" ? !args.p_selection.keys.includes(bank + ":a") : args.p_selection.keys.includes(bank + ":a")
  ));
  return { rows, total, selected, existing, token: JSON.stringify([args.p_notebook_id, args.p_filters, args.p_selection]) };
}

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("salvar seleção no caderno", () => {
  const attempts: { name: string; args: Record<string, unknown> }[] = [];
  let loseResponse = false;
  let viewport = 1024;

  beforeEach(() => {
    viewport = window.innerWidth;
    platform.native = false;
    attempts.length = 0;
    loseResponse = false;
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      attempts.push({ name, args });
      if (name === "notebook_gallery") return { data: notebooks };
      if (name === "notebook_batch_facets") return { data: facets };
      if (name === "notebook_batch_preview") return { data: fixturePreview(args as PreviewArgs) };
      if (name === "notebook_batch_apply" && loseResponse) {
        loseResponse = false;
        return { error: { code: "" } };
      }
      if (name === "notebook_batch_apply") return { data: { notebookId: "review", affected: 2 } };
      throw new Error("RPC inesperado: " + name);
    });
  });
  afterEach(() => {
    cleanup();
    window.innerWidth = viewport;
    vi.restoreAllMocks();
  });

  it("permite a conta comum salvar em um caderno existente com contagem de novas questões", async () => {
    show(<PublicBulkBar ids={["a", "b"]} onDone={() => {}} adminActions={undefined} />);
    expect(screen.queryByRole("button", { name: "Editar em lote" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar em caderno" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Salvar em caderno" }));
    await dialog.findByRole("button", { name: "Adicionar 1 questão" });
    fireEvent.change(dialog.getByLabelText("Caderno de destino"), { target: { value: "review" } });
    fireEvent.click(await dialog.findByRole("button", { name: "Adicionar 2 questões" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(attempts.find(call => call.name === "notebook_batch_apply")?.args).toMatchObject({
      p_notebook_id: "review", p_selection: { mode: "manual", keys: ["public:a", "public:b"] },
    });
  });

  it("preserva pares na prévia e aplicação de cadernos sem modificar o filtro privado", async () => {
    const selected = parsePublicSearch({area:["Pediatria","Pneumologia"],subject:["Asma"]});
    const filters = publicNotebookFilters(selected);
    expect(filters.subjects).toEqual(["Asma"]);
    expect(filters.area_subject_pairs).toEqual([{area:"Pediatria",subject:"Asma na infância e adolescência"}]);
    expect(batchFilters({...filters,areas:["Pneumologia"]}).area_subject_pairs).toBeUndefined();
    expect(privateNotebookFilters("Pediatria",["Asma"],[],"Todas")).not.toHaveProperty("area_subject_pairs");
    expect(publicNotebookFilters(parsePublicSearch({area:["Pediatria"],search:"Asma"}))).toMatchObject({
      subjects:["Asma"],area_subject_pairs:[{area:"Pediatria",subject:"Asma na infância e adolescência"}],
    });
    show(<NotebookBatchDialog userId="user" bank="public" initialFilters={filters} initialIds={["a","b"]} />);
    fireEvent.click(screen.getByRole("button",{name:"Salvar em caderno"}));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(await dialog.findByLabelText("Caderno de destino"),{target:{value:"review"}});
    fireEvent.click(await dialog.findByRole("button",{name:"Adicionar 2 questões"}));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const applied = attempts.find(call=>call.name==="notebook_batch_apply")?.args;
    const previews = attempts.filter(call=>call.name==="notebook_batch_preview");
    expect(applied?.["p_filters"]).toEqual(previews.at(-1)?.args["p_filters"]);
    expect(applied?.["p_filters"]).toMatchObject({area_subject_pairs:filters.area_subject_pairs,subjects:["Asma"]});
  });

  it("repete exatamente a operação quando a resposta se perde e cria um novo caderno no Meu Banco", async () => {
    loseResponse = true;
    show(<NotebookBatchDialog userId="user" bank="private" initialIds={["a", "b", "a"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar em caderno" }));
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByRole("option", { name: "Criar novo caderno" });
    fireEvent.change(dialog.getByLabelText("Caderno de destino"), { target: { value: "new" } });
    fireEvent.change(dialog.getByLabelText("Nome do novo caderno"), { target: { value: "  Prova  final " } });
    fireEvent.click(await dialog.findByRole("button", { name: "Adicionar 2 questões" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("Verifique a conexão");
    expect(dialog.getByLabelText("Nome do novo caderno")).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [first, second] = attempts.filter(call => call.name === "notebook_batch_apply");
    expect(first?.args).toMatchObject({
      p_notebook_id: null, p_new_name: "Prova final", p_selection: { keys: ["private:a", "private:b"] },
    });
    expect(second?.args).toEqual(first?.args);
  });

  it("mantém marcações entre as páginas e exige confirmação para adicionar o banco inteiro", async () => {
    show(<NotebookBatchDialog userId="user" notebook={{ id: "review", name: "Pediatria" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar questões" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(await dialog.findByRole("checkbox", { name: /Questão 1 Banco/ }));
    await dialog.findByRole("button", { name: "Adicionar 1 questão" });
    fireEvent.click(dialog.getByRole("button", { name: "Próxima" }));
    fireEvent.click(await dialog.findByRole("checkbox", { name: /Questão 21 Banco/ }));
    await dialog.findByRole("button", { name: "Adicionar 2 questões" });
    fireEvent.click(dialog.getByRole("button", { name: "Anterior" }));
    expect(await dialog.findByRole("checkbox", { name: /Questão 1 Banco/ })).toBeChecked();
    fireEvent.click(dialog.getByRole("button", { name: "Selecionar todos os resultados" }));
    const add = await dialog.findByRole("button", { name: "Adicionar 44 questões" });
    expect(add).toBeDisabled();
    fireEvent.click(dialog.getByRole("checkbox", { name: /todo o banco/ }));
    fireEvent.click(add);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(attempts.find(call => call.name === "notebook_batch_apply")?.args).toMatchObject({
      p_confirmed: true, p_selection: { mode: "all", keys: [] },
    });
  }, 15000);

  it("confirma a remoção na interface mobile e registra o botão Voltar no Android", async () => {
    platform.native = true;
    window.innerWidth = 390;
    show(<NotebookBatchDialog userId="user" notebook={{ id: "review", name: "Pediatria" }} remove />);
    fireEvent.click(screen.getByRole("button", { name: "Remover questões" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    act(() => { expect(handleNativeBack()).toBe(true); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover questões" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("radio", { name: "Remover em massa" }));
    const remove = await dialog.findByRole("button", { name: "Remover 2 questões" });
    expect(remove).toBeDisabled();
    fireEvent.click(dialog.getByRole("checkbox", { name: /confirmo a remoção/i }));
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(attempts.find(call => call.name === "notebook_batch_apply")?.args).toMatchObject({
      p_remove: true, p_confirmed: true,
    });
  });

  it("agrupa a edição atrás de um botão e atualiza só os campos preenchidos", async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn();
    render(<PublicBulkBar ids={["a", "b"]} onDone={vi.fn()} adminActions={{ update, remove }} />);
    expect(screen.getByText("2 questões selecionadas")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Editar em lote" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Nova área")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const form = screen.getByRole("form", { name: "Editar dados das questões" });
    const apply = within(form).getByRole("button", { name: "Aplicar alterações" });
    expect(apply).toBeDisabled();
    fireEvent.change(within(form).getByLabelText("Nova área"), { target: { value: " Pediatria " } });
    fireEvent.change(within(form).getByLabelText("Ano"), { target: { value: "2025" } });
    await act(async () => { fireEvent.click(apply); });
    expect(update).toHaveBeenCalledExactlyOnceWith(["a", "b"], { area: "Pediatria", ano: 2025 });
    expect(within(form).getByLabelText("Nova área")).toHaveValue("");
    expect(remove).not.toHaveBeenCalled();
  });

  it("preserva os campos após erro e só exclui após confirmação", async () => {
    const update = vi.fn().mockRejectedValue(new Error("Erro temporário"));
    const remove = vi.fn().mockRejectedValueOnce(new Error("Erro temporário")).mockResolvedValueOnce(undefined);
    const onDone = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    render(<PublicBulkBar ids={["a"]} onDone={onDone} adminActions={{ update, remove }} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar em lote" }));
    const field = screen.getByLabelText("Novo assunto");
    fireEvent.change(field, { target: { value: "Asma" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aplicar alterações" })); });
    expect(field).toHaveValue("Asma");
    fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" }));
    expect(confirm).toHaveBeenCalledWith("Excluir a questão selecionada do Banco Público?");
    expect(remove).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" })); });
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" })); });
    expect(remove).toHaveBeenLastCalledWith(["a"]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
