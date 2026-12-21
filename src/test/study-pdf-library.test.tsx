import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudyPdfLibrary } from "@/components/StudyPdfLibrary";

const mocks = vi.hoisted(() => ({
  session: { owner: "owner-a" },
  list: vi.fn(),
  reserve: vi.fn(),
  upload: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  validate: vi.fn(),
}));
vi.mock("@/lib/store", () => ({
  useSession: () => ({ session: { user: { id: mocks.session.owner } } }),
}));
vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({
    facets: [{ kind: "subject", parent: "Pediatria", value: "Pneumologia" }],
    pending: false,
    partial: false,
    retry: vi.fn(),
  }),
}));
vi.mock("@/components/PdfSplitViewer", () => ({
  PdfSplitViewer: ({
    initialPage,
    onPageChange,
  }: {
    initialPage: number;
    onPageChange: (n: number) => void;
  }) => (
    <>
      <p>Página inicial: {initialPage}</p>
      <button onClick={() => onPageChange(initialPage + 1)}>Próxima página</button>
    </>
  ),
}));
vi.mock("@/lib/study-pdfs", () => ({
  listStudyPdfs: mocks.list,
  studyPdfTopicsKey: (owner: string) => ["study-pdf-topics", owner],
  reserveStudyPdf: mocks.reserve,
  uploadStudyPdf: mocks.upload,
  readStudyPdf: mocks.read,
  saveStudyPdfPage: mocks.save,
  deleteStudyPdf: mocks.remove,
  validateStudyPdf: mocks.validate,
  suggestPdfTitle: (name: string) => name.replace(/\.pdf$/i, ""),
  isStudyPdfNotInstalled: (e: { code?: string }) => e?.code === "PGRST205",
}));
const doc = {
  id: "pdf-1",
  user_id: "owner-a",
  title: "Aula de pneumologia",
  last_page: 3,
  area: "Pediatria",
  subject: "Pneumologia",
  ready: true,
  size_bytes: 1200,
  created_at: "2026-12-21",
};
const file = new File(["%PDF-1.7"], "Aula.pdf", { type: "application/pdf" });

function setup(scope?: { area: string; subject?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<StudyPdfLibrary scope={scope} />, { wrapper });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.owner = "owner-a";
  mocks.list.mockResolvedValue({ rows: [doc] });
  mocks.read.mockResolvedValue(file);
  mocks.save.mockResolvedValue(undefined);
  mocks.validate.mockResolvedValue(undefined);
  mocks.reserve.mockResolvedValue(undefined);
  mocks.upload.mockResolvedValue(undefined);
});
afterEach(cleanup);

it("envia um PDF com título e classificação e atualiza a lista", async () => {
  mocks.list.mockResolvedValueOnce({ rows: [] });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Adicionar PDF" }));
  const form = screen.getByRole("dialog");
  fireEvent.change(within(form).getByLabelText("Arquivo PDF"), { target: { files: [file] } });
  fireEvent.change(within(form).getByLabelText("Área (opcional)"), {
    target: { value: "Pediatria" },
  });
  fireEvent.change(within(form).getByLabelText("Assunto (opcional)"), {
    target: { value: "Pneumologia" },
  });
  fireEvent.click(within(form).getByRole("button", { name: "Enviar PDF" }));
  await waitFor(() =>
    expect(mocks.reserve).toHaveBeenCalledWith(
      "owner-a",
      expect.objectContaining({ size_bytes: file.size }),
      { title: "Aula", area: "Pediatria", subject: "Pneumologia" },
    ),
  );
  expect(mocks.upload).toHaveBeenCalledWith(
    "owner-a",
    file,
    expect.objectContaining({ size_bytes: file.size }),
  );
  expect(await screen.findByRole("button", { name: "Abrir PDF" })).toBeVisible();
});
it("retoma a página salva, grava ao avançar e limpa o leitor ao trocar de conta", async () => {
  const ui = setup();
  fireEvent.click(await screen.findByRole("button", { name: "Abrir PDF" }));
  expect(await screen.findByText("Página inicial: 3")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith("owner-a", "pdf-1", 4));
  mocks.session.owner = "owner-b";
  mocks.list.mockResolvedValue({ rows: [] });
  ui.rerender(<StudyPdfLibrary />);
  expect(await screen.findByText("Nenhum PDF na biblioteca")).toBeVisible();
  expect(screen.queryByText("Página inicial: 3")).not.toBeInTheDocument();
});
it("não habilita uploads quando falta a migração", async () => {
  mocks.list.mockRejectedValue({ code: "PGRST205" });
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("ainda não está ativa");
  expect(screen.queryByRole("button", { name: "Adicionar PDF" })).not.toBeInTheDocument();
});

it("filtra a aba e vincula automaticamente o envio ao assunto aberto", async () => {
  const scope = { area: "Pediatria", subject: "Pneumologia" };
  setup(scope);
  fireEvent.click(await screen.findByRole("button", { name: "Adicionar PDF" }));
  expect(mocks.list).toHaveBeenCalledWith("owner-a", 0, expect.any(AbortSignal), scope);
  const form = screen.getByRole("dialog");
  expect(within(form).getByText("Vínculo: Pediatria · Pneumologia")).toBeVisible();
  expect(within(form).queryByRole("combobox")).not.toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText("Arquivo PDF"), { target: { files: [file] } });
  fireEvent.click(within(form).getByRole("button", { name: "Enviar PDF" }));
  await waitFor(() =>
    expect(mocks.reserve).toHaveBeenCalledWith("owner-a", expect.anything(), {
      title: "Aula",
      ...scope,
    }),
  );
});
