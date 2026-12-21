import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { CommunityKits, StudyKitShelf } from "@/components/StudyKits";
import type { KitViewSearch } from "@/lib/study-navigation";

const M = vi.hoisted(() => ({
  rpc: vi.fn(),
  withPdfs: vi.fn(),
  preview: vi.fn(),
  imported: vi.fn(),
  navigate: vi.fn(),
  owner: "autora",
  kit: "10000000-0000-4000-8000-000000000001",
  edition: "10000000-0000-4000-8000-000000000002",
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => M.navigate,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      const p = Promise.resolve(M.rpc(...args));
      return Object.assign(p, { abortSignal: () => p });
    },
  },
}));
vi.mock("@/lib/public-bank", () => ({ usePublicBank: vi.fn() }));
vi.mock("@/lib/summary-catalog", () => ({
  useInvalidateSummaryCatalog: () => () => Promise.resolve(),
}));
vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({
    facets: [],
    pending: false,
    partial: false,
    retry: vi.fn(),
  }),
}));
vi.mock("@/lib/study-kit-pdfs", () => ({
  useKitPdfs: () => ({
    data: [
      {
        id: "pdf-a",
        user_id: M.owner,
        title: "Apostila A",
        area: "Pediatria",
        subject: "Asma",
        ready: true,
      },
      {
        id: "pdf-b",
        user_id: M.owner,
        title: "Apostila B",
        area: "Pediatria",
        subject: "Asma",
        ready: true,
      },
    ],
  }),
  kitPdfTopic: (p: { area: string; subject: string }) => ({ area: p.area, subject: p.subject }),
}));
vi.mock("@/lib/kit-pdf-sharing", () => ({
  KIT_PDF_SHARE_LIMIT: 5,
  listSharedKitPdfs: M.preview,
  listImportedKitPdfs: M.imported,
  shareKitWithPdfs: M.withPdfs,
  sharedKitPdfsKey: (u: string, e: string) => ["shared", u, e],
  importedKitPdfsKey: (u: string, k: string) => ["imported", u, k],
  sharedKitPdfTopic: (p: { area: string; subject: string }) => ({
    area: p.area,
    subject: p.subject,
  }),
}));
vi.mock("@/components/StudyKitFiles", () => ({
  StudyKitFiles: ({ sharedFiles }: { sharedFiles?: React.ReactNode }) => <>{sharedFiles}</>,
}));
vi.mock("@/components/SharedKitPdfs", () => ({
  SharedKitPdfs: ({ files }: { files: Array<{ title: string }> }) => (
    <ul>
      {files.map((item) => (
        <li key={item.title}>{item.title}</li>
      ))}
    </ul>
  ),
}));

function renderReact(node: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false } },
        })
      }
    >
      {node}
    </QueryClientProvider>,
  );
}
function Shelf({ opened = true, files = false }: { opened?: boolean; files?: boolean }) {
  const [view, onView] = useState<KitViewSearch>(
    opened ? { studyKit: M.kit, ...(files ? { kitView: "arquivos" as const } : {}) } : {},
  );
  return <StudyKitShelf userId={M.owner} view={view} onView={onView} openSummary={vi.fn()} />;
}
const content = {
  id: "s1",
  kind: "summary",
  title: "Resumo",
  available: true,
  area: "Geral",
  subject: "Tema",
};
const kit = { id: M.kit, title: "Meu kit", description: "", imported: false, items: [content] };
beforeEach(() => {
  vi.resetAllMocks();
  M.rpc.mockImplementation((name: string) => {
    if (name === "study_kits_list") return { data: [kit] };
    if (name === "study_kit_share") return { data: M.edition };
    if (name === "study_kit_discover") return { data: [] };
    if (name === "study_kit_preview")
      return {
        data: {
          id: M.edition,
          author: "Autora",
          title: "Kit recebido",
          description: "",
          items: [],
        },
      };
    if (name === "study_kit_import") return { data: { id: M.kit, skipped: 0 } };
    throw new Error(name);
  });
  M.withPdfs.mockResolvedValue(M.edition);
  M.preview.mockResolvedValue([]);
  M.imported.mockResolvedValue([]);
});
async function share() {
  renderReact(<Shelf />);
  fireEvent.click(await screen.findByRole("button", { name: "Compartilhar" }));
  return screen.getByRole("dialog");
}
it("não inclui PDFs não selecionados ao publicar edição", async () => {
  const dialog = await share();
  expect(within(dialog).getByRole("checkbox", { name: "Apostila A" })).not.toBeChecked();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /Tenho permissão/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Compartilhar edição" }));
  await waitFor(() => expect(M.rpc).toHaveBeenCalledWith("study_kit_share", expect.anything()));
  expect(M.withPdfs).not.toHaveBeenCalled();
});
it("só compartilha os PDFs selecionados e pede confirmação de novo após alterar seleção", async () => {
  const dialog = await share();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /Tenho permissão/ }));
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "Apostila A" }));
  expect(within(dialog).getByRole("checkbox", { name: /Tenho permissão/ })).not.toBeChecked();
  expect(within(dialog).getByRole("button", { name: "Compartilhar edição" })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /Tenho permissão/ }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Compartilhar edição" }));
  await waitFor(() =>
    expect(M.withPdfs).toHaveBeenCalledWith(
      M.owner,
      M.kit,
      "link",
      [expect.objectContaining({ id: "pdf-a" })],
      expect.any(String),
    ),
  );
  expect(M.rpc).not.toHaveBeenCalledWith("study_kit_share", expect.anything());
});
it("os cards de kits usam a mesma transição de fundo e borda das áreas", async () => {
  renderReact(<Shelf opened={false} />);
  const card = (await screen.findByRole("button", { name: "Abrir kit: Meu kit" })).closest("li");
  expect(card).toHaveClass("transition-colors", "hover:border-ring/50", "hover:bg-muted");
});

it("exibe os PDFs da edição na aba Arquivos do kit recebido", async () => {
  M.rpc.mockReturnValue({ data: [{ ...kit, imported: true, items: [] }] });
  M.imported.mockResolvedValue([
    { id: "publicado", title: "PDF da edição", area: "Pediatria", subject: "Asma" },
  ]);
  renderReact(<Shelf files />);
  expect(await screen.findByText("PDF da edição")).toBeVisible();
  expect(screen.getByRole("tab", { name: "Arquivos" })).toHaveAttribute("aria-selected", "true");
  expect(M.imported).toHaveBeenCalledWith(M.owner, M.kit, expect.any(AbortSignal));
});
