import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CommunityKits, StudyKitShelf } from "@/components/StudyKits";
import type { KitItem } from "@/lib/study-kits";

const { rpc, navigate } = vi.hoisted(() => ({ rpc: vi.fn(), navigate: vi.fn() }));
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
  rpc.mockReset();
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
  mount(<StudyKitShelf userId="autora" openSummary={vi.fn()} />);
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
