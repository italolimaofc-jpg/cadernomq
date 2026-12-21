import { useState } from "react";
import type { KitViewSearch } from "@/lib/study-navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CommunityKits, StudyKitShelf } from "@/components/StudyKits";
import type { KitItem } from "@/lib/study-kits";
import type { StudyPdf } from "@/lib/study-pdfs";

function Shelf({
  openSummary,
}: {
  openSummary: (item: KitItem, trigger: HTMLButtonElement) => void;
}) {
  const [view, onView] = useState<KitViewSearch>({});
  return <StudyKitShelf userId="autora" view={view} onView={onView} openSummary={openSummary} />;
}

const { rpc, navigate, kitFiles, linkKitPdf, unlinkKitPdf, listStudyPdfs } = vi.hoisted(() => ({
  rpc: vi.fn(),
  navigate: vi.fn(),
  kitFiles: vi.fn(),
  linkKitPdf: vi.fn(),
  unlinkKitPdf: vi.fn(),
  listStudyPdfs: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => navigate,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      const p = Promise.resolve(rpc(...args));
      return Object.assign(p, { abortSignal: () => p });
    },
  },
}));
vi.mock("@/lib/study-kit-pdfs", async (original) => ({
  ...(await original<typeof import("@/lib/study-kit-pdfs")>()),
  useKitPdfs: kitFiles,
  linkKitPdf,
  unlinkKitPdf,
}));
vi.mock("@/lib/study-pdfs", async (original) => ({
  ...(await original<typeof import("@/lib/study-pdfs")>()),
  listStudyPdfs,
}));
vi.mock("@/components/StudyPdfLibrary", () => ({
  StudyPdfReader: ({ pdf, page }: { pdf: StudyPdf; page: number }) => (
    <div role="dialog">
      Leitor: {pdf.title}, página {page}
    </div>
  ),
}));
vi.mock("@/lib/public-bank", () => ({ usePublicBank: vi.fn() }));
vi.mock("@/lib/summary-catalog", () => ({
  useInvalidateSummaryCatalog: () => () => Promise.resolve(),
}));
vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({
    facets: [
      { kind: "area", value: "Pediatria" },
      { kind: "subject", parent: "Pediatria", value: "Asma" },
    ],
    pending: false,
    partial: false,
    retry: vi.fn(),
  }),
}));
const sample: KitItem = {
  id: "s1",
  kind: "summary",
  title: "Resumo de asma",
  area: "Pediatria",
  subject: "Asma",
  available: true,
};
const key = "10000000-0000-4000-8000-000000000001";
function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}
beforeEach(() => {
  localStorage.clear();
  rpc.mockReset();
  kitFiles.mockReset().mockReturnValue({ data: [] });
  linkKitPdf.mockReset().mockResolvedValue(undefined);
  unlinkKitPdf.mockReset().mockResolvedValue(undefined);
  listStudyPdfs.mockReset();
});
it("monta e salva um kit particular sem acionar publicação", async () => {
  let saved = false;
  rpc.mockImplementation((name: string) => {
    if (name === "study_kits_list")
      return {
        data: saved
          ? [{ id: key, title: "Meu kit", description: "", imported: false, items: [sample] }]
          : [],
      };
    if (name === "study_kit_find") return { data: [sample] };
    if (name === "study_kit_save") {
      saved = true;
      return { data: key };
    }
    throw new Error(name);
  });
  mount(<Shelf openSummary={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Criar kit" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Nome do kit"), { target: { value: "Meu kit" } });
  fireEvent.click(await within(dialog).findByRole("button", { name: "Adicionar Resumo de asma" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar kit privado" }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      "study_kit_save",
      expect.objectContaining({ p_title: "Meu kit", p_items: [{ id: "s1", kind: "summary" }] }),
    ),
  );
  await screen.findByRole("heading", { name: "Meu kit" });
  expect(rpc.mock.calls.some(([name]) => name === "study_kit_share")).toBe(false);
});
it("pede vínculo para o baralho desconhecido antes de importar pela prévia da Comunidade", async () => {
  rpc.mockImplementation((name: string) => {
    if (name === "study_kit_discover") return { data: [] };
    if (name === "study_kit_preview")
      return {
        data: {
          id: key,
          title: "Kit de revisão",
          description: "",
          author: "Autora",
          items: [
            sample,
            {
              ...sample,
              id: "d1",
              kind: "deck",
              title: "Baralho de revisão",
              subject: "Tema antigo",
            },
          ],
        },
      };
    if (name === "study_kit_import") return { data: { id: key, skipped: 0 } };
    throw new Error(name);
  });
  mount(<CommunityKits userId="leitora" edition={key} />);
  fireEvent.click(await screen.findByRole("button", { name: "Importar kit" }));
  const confirm = screen.getByRole("button", { name: "Confirmar importação" });
  expect(confirm).toBeDisabled();
  const fields = screen.getAllByLabelText("Área");
  fireEvent.change(fields.at(-1)!, { target: { value: "Pediatria" } });
  fireEvent.change(screen.getAllByLabelText("Assunto (opcional)").at(-1)!, {
    target: { value: "Asma" },
  });
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      "study_kit_import",
      expect.objectContaining({
        p_edition: key,
        p_links: {
          "summary:s1": { area: "Pediatria", subject: "Asma" },
          "deck:d1": { area: "Pediatria", subject: "Asma" },
        },
      }),
    ),
  );
  await screen.findByRole("heading", { name: "Kit no seu acervo" });
});

it("mantém o assunto nas três abas, sem puxar questões do banco fora do kit", async () => {
  const openSummary = vi.fn();
  rpc.mockReturnValue({
    data: [
      {
        id: key,
        title: "Pediatria respiratória",
        description: "",
        imported: true,
        items: [
          sample,
          { ...sample, kind: "deck", id: "d1", title: "Baralho de asma" },
          {
            ...sample,
            kind: "deck",
            id: "d2",
            title: "Baralho de pneumonia",
            subject: "Pneumonias",
          },
          { ...sample, kind: "question", id: "q1", title: "Questão de asma" },
          {
            ...sample,
            kind: "question",
            id: "q2",
            title: "Questão de pneumonia",
            subject: "Pneumonias",
          },
          { ...sample, id: "s2", title: "Resumo avulso", area: "", subject: "" },
        ],
      },
    ],
  });
  mount(<Shelf openSummary={openSummary} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir kit: Pediatria respiratória" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Pediatria respiratória" })).toBeInTheDocument();
  const subject = screen.getByLabelText("Assunto") as HTMLSelectElement;
  const choose = (label: string) =>
    fireEvent.change(subject, {
      target: { value: (screen.getByRole("option", { name: label }) as HTMLOptionElement).value },
    });
  const tab = (label: string) =>
    fireEvent.mouseDown(screen.getByRole("tab", { name: label }), { button: 0, ctrlKey: false });
  choose("Asma");
  expect(screen.queryByText("Resumo avulso")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Abrir resumo" }));
  expect(openSummary).toHaveBeenCalledWith(sample, expect.any(HTMLButtonElement));
  tab("Flashcards");
  expect(screen.getByText("Baralho de asma")).toBeInTheDocument();
  expect(screen.queryByText("Baralho de pneumonia")).not.toBeInTheDocument();
  tab("Questões");
  expect(subject.selectedOptions[0]?.textContent).toBe("Asma");
  expect(screen.getByText("Questão de asma")).toBeInTheDocument();
  expect(screen.queryByText("Questão de pneumonia")).not.toBeInTheDocument();
  choose("Pneumonias");
  tab("Resumos");
  expect(screen.getByText("Não há resumos deste assunto neste kit.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Ver todos os assuntos" }));
  expect(screen.getByText("Resumo de asma")).toBeInTheDocument();
  choose("Sem vínculo");
  expect(screen.getByText("Resumo avulso")).toBeInTheDocument();
  expect(screen.queryByText("Resumo de asma")).not.toBeInTheDocument();
  expect(rpc.mock.calls.every(([name]) => name === "study_kits_list")).toBe(true);
});

it("abre, vincula e desvincula PDFs em Arquivos; temas de PDFs entram no seletor", async () => {
  const pdf: StudyPdf = {
    id: "pdf1",
    user_id: "autora",
    title: "Puericultura",
    area: "Pediatria",
    subject: "Crescimento",
    ready: true,
    size_bytes: 140,
    last_page: 6,
    created_at: "2026-12-21",
  };
  const extra: StudyPdf = {
    ...pdf,
    id: "pdf2",
    title: "Avaliação de puberdade",
    subject: "Puberdade",
  };
  kitFiles.mockReturnValue({ data: [pdf] });
  listStudyPdfs.mockResolvedValue({ rows: [pdf, extra], next: undefined });
  rpc.mockReturnValue({
    data: [{ id: key, title: "Meu kit", description: "", imported: false, items: [sample] }],
  });
  mount(<Shelf openSummary={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir kit: Meu kit" }));
  const topic = screen.getByRole("option", { name: "Crescimento" }) as HTMLOptionElement;
  fireEvent.change(screen.getByLabelText("Assunto"), { target: { value: topic.value } });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Arquivos" }), { button: 0, ctrlKey: false });
  expect(await screen.findByText("Puericultura")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Vincular PDF" }));
  const picker = await screen.findByRole("dialog");
  expect(
    await within(picker).findByRole("button", { name: "Puericultura já vinculado" }),
  ).toBeDisabled();
  fireEvent.click(within(picker).getByRole("button", { name: "Vincular Avaliação de puberdade" }));
  await waitFor(() => expect(linkKitPdf).toHaveBeenCalledWith("autora", key, extra.id));
  await waitFor(() =>
    expect(
      within(picker).getByRole("button", { name: "Vincular Avaliação de puberdade" }),
    ).toBeEnabled(),
  );
  fireEvent.click(within(picker).getByRole("button", { name: "Fechar" }));

  fireEvent.click(screen.getByRole("button", { name: "Desvincular Puericultura deste kit" }));
  await waitFor(() => expect(unlinkKitPdf).toHaveBeenCalledWith("autora", key, pdf.id));
  fireEvent.click(screen.getByRole("button", { name: "Abrir PDF: Puericultura" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("Leitor: Puericultura, página 6");
});

it("edita o ícone clicando nele, preserva a navegação e permite restaurar o padrão", async () => {
  rpc.mockImplementation((name: string) => {
    if (name === "study_kits_list")
      return {
        data: [{ id: key, title: "Meu kit", description: "", imported: false, items: [sample] }],
      };
    if (name === "list_imported_kit_pdfs") return { data: [] };
    throw new Error(name);
  });
  const start = mount(<Shelf openSummary={vi.fn()} />);
  const badge = () => screen.getByRole("button", { name: "Alterar ícone do kit: Meu kit" });
  const value = () => badge().querySelector("[data-study-icon]")?.getAttribute("data-study-icon");
  fireEvent.click(await screen.findByRole("button", { name: "Alterar ícone do kit: Meu kit" }));
  const picker = await screen.findByRole("dialog", { name: "Ícone do kit" });
  expect(screen.getByText("Kits de estudo", { selector: "h2" })).toBeInTheDocument();
  fireEvent.click(within(picker).getByRole("button", { name: "Coração" }));
  fireEvent.click(within(picker).getByRole("button", { name: "Salvar ícone" }));
  expect(value()).toBe("heart");
  start.unmount();
  mount(<Shelf openSummary={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir kit: Meu kit" }));
  expect(await screen.findByRole("heading", { name: "Meu kit" })).toBeInTheDocument();
  expect(value()).toBe("heart");
  fireEvent.click(badge());
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(value()).toBe("kit");
});

const editorPdf: StudyPdf = {
  id: "editor-pdf",
  user_id: "autora",
  title: "Apostila de asma",
  area: "Pediatria",
  subject: "Asma",
  ready: true,
  size_bytes: 1200,
  last_page: 1,
  created_at: "2026-12-21",
};

it("cria um kit só com PDFs, conserva o mesmo ID após falha e não publica", async () => {
  let created: string | undefined;
  rpc.mockImplementation((name: string, params: { p_id?: string }) => {
    if (name === "study_kits_list")
      return {
        data: created
          ? [{ id: created, title: "Só PDFs", description: "", imported: false, items: [] }]
          : [],
      };
    if (name === "study_kit_find" || name === "list_imported_kit_pdfs") return { data: [] };
    if (name === "study_kit_save") {
      created = params.p_id;
      return { data: created };
    }
    throw new Error(name);
  });
  listStudyPdfs.mockResolvedValue({
    rows: [
      editorPdf,
      { ...editorPdf, id: "pending", title: "Envio incompleto", ready: false },
      { ...editorPdf, id: "forasteiro", user_id: "outra", title: "Outra conta" },
    ],
    next: undefined,
  });
  linkKitPdf.mockRejectedValueOnce(new Error("Falhou"));
  mount(<Shelf openSummary={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Criar kit" }));
  const dialog = await screen.findByRole("dialog");
  const ui = within(dialog);
  fireEvent.change(ui.getByLabelText("Nome do kit"), { target: { value: "Só PDFs" } });
  fireEvent.click(ui.getByRole("button", { name: "Arquivos" }));
  fireEvent.click(await ui.findByRole("button", { name: "Adicionar PDF: Apostila de asma" }));
  expect(ui.queryByText("Envio incompleto")).not.toBeInTheDocument();
  expect(ui.queryByText("Outra conta")).not.toBeInTheDocument();
  expect(ui.getByRole("button", { name: "Remover PDF: Apostila de asma" })).toBeInTheDocument();
  expect(linkKitPdf).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole("button", { name: "Salvar kit privado" }));
  expect(await ui.findByRole("alert")).toHaveTextContent("O kit foi salvo");
  const retryId = created;
  expect(retryId).toBeTruthy();
  fireEvent.click(ui.getByRole("button", { name: "Salvar kit privado" }));
  await screen.findByRole("heading", { name: "Só PDFs" });
  expect(linkKitPdf.mock.calls).toEqual([
    ["autora", retryId, editorPdf.id],
    ["autora", retryId, editorPdf.id],
  ]);
  expect(
    rpc.mock.calls.filter(([name]) => name === "study_kit_save").map(([, params]) => params),
  ).toEqual([
    expect.objectContaining({ p_id: retryId, p_items: [] }),
    expect.objectContaining({ p_id: retryId, p_items: [] }),
  ]);
  expect(rpc.mock.calls.some(([name]) => name.includes("share"))).toBe(false);
});

it("edita os PDFs na mesma janela, sem alterar vínculos ao cancelar", async () => {
  const nextPdf = { ...editorPdf, id: "novo-pdf", title: "Protocolo de asma" };
  kitFiles.mockReturnValue({ data: [editorPdf] });
  listStudyPdfs.mockResolvedValue({ rows: [editorPdf, nextPdf], next: undefined });
  rpc.mockImplementation((name: string) => {
    if (name === "study_kits_list")
      return {
        data: [{ id: key, title: "Meu kit", description: "", imported: false, items: [sample] }],
      };
    if (name === "study_kit_save") return { data: key };
    if (name === "study_kit_find") return { data: [sample] };
    if (name === "list_imported_kit_pdfs") return { data: [] };
    throw new Error(name);
  });
  mount(<Shelf openSummary={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir kit: Meu kit" }));
  async function edit() {
    fireEvent.click(await screen.findByRole("button", { name: "Editar kit" }));
    const ui = within(await screen.findByRole("dialog", { name: "Editar kit" }));
    fireEvent.click(ui.getByRole("button", { name: "Arquivos" }));
    expect(await ui.findByRole("button", { name: "Apostila de asma incluído" })).toBeDisabled();
    fireEvent.click(ui.getByRole("button", { name: "Remover PDF: Apostila de asma" }));
    fireEvent.click(ui.getByRole("button", { name: "Adicionar PDF: Protocolo de asma" }));
    return ui;
  }
  const first = await edit();
  fireEvent.click(first.getByRole("button", { name: "Cancelar" }));
  expect(linkKitPdf).not.toHaveBeenCalled();
  expect(unlinkKitPdf).not.toHaveBeenCalled();
  const second = await edit();
  fireEvent.click(second.getByRole("button", { name: "Salvar kit privado" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(linkKitPdf).toHaveBeenCalledExactlyOnceWith("autora", key, nextPdf.id);
  expect(unlinkKitPdf).toHaveBeenCalledExactlyOnceWith("autora", key, editorPdf.id);
});
