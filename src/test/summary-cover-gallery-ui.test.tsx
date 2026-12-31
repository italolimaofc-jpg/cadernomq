import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CoverEditor, SummaryCoverShelf } from "@/components/SummaryCoverShelf";
import { defaultSummaryCover, type SummaryCover } from "@/lib/summary-covers";

const mock = vi.hoisted(() => ({
  covers: [] as SummaryCover[],
  rpc: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: () => ({ abortSignal: async () => ({ data: mock.covers, error: null }) }),
      }),
    }),
    rpc: mock.rpc,
    storage: { from: () => ({ remove: mock.remove, download: mock.download }) },
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const row = {
  id: "30000000-0000-0000-0000-000000000003",
  title: "Arritmias",
  area: "Cardiologia",
  subject: "Clínica",
  user_id: "owner",
};
function withClient(component: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
      }
    >
      {component}
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  mock.covers = [];
  mock.rpc.mockReset();
  mock.remove.mockReset();
  mock.download.mockReset();
  mock.rpc.mockImplementation(async (_name, args) => {
    const next: SummaryCover = {
      summary_id: args.p_summary_id,
      revision: args.p_expected_revision + 1,
      design: args.p_design,
      tone: args.p_tone,
      image_path: args.p_image_path,
      updated_at: "2026-12-31T00:00:00Z",
      cover_area: args.p_cover_area,
      cover_original: args.p_cover_original,
    };
    mock.covers = [next];
    return { data: next, error: null };
  });
});
afterEach(cleanup);

it("opens actual summary-card menu, browses 560 image-only tiles, chooses another area and tone, saves to v2 and refreshes summary card", async () => {
  withClient(<SummaryCoverShelf rows={[row]} userId="owner" onOpen={vi.fn()} />);
  const action = screen.getByRole("button", { name: "Ações para Arritmias" });
  fireEvent.keyDown(action, { key: "Enter", code: "Enter" });
  await waitFor(() =>
    expect(screen.getByRole("menuitem", { name: "Editar capa" })).toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Editar capa" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog.querySelectorAll(".summary-gallery-tile")).toHaveLength(560);
  expect(dialog.querySelector(".summary-gallery-section h3")).toHaveTextContent("Cardiologia");
  const area = within(dialog).getByRole("region", { name: "Cardiologia" });
  const toggle = within(area).getByRole("button", { name: "Ver todas" });
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(area.querySelector(".summary-gallery-grid")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Buscar uma área" }), {
    target: { value: "urologia" },
  });
  expect(dialog.querySelectorAll(".summary-gallery-tile")).toHaveLength(10);
  const chosen = within(dialog).getByRole("button", { name: "Urologia — capa 9" });
  expect(chosen.textContent).toBe("");
  expect(chosen.querySelector("img")).toHaveAttribute("loading", "lazy");
  fireEvent.click(chosen);
  expect(chosen).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(dialog).getAllByRole("button", { name: "Verde sálvia" })[0]!);
  expect(dialog.querySelector(".summary-cover-face-preview .summary-cover-tint")).toHaveStyle({
    opacity: "0.28",
  });
  expect(dialog.querySelector(".summary-cover-face-preview img")).toHaveAttribute(
    "src",
    "/summary-cover-gallery/v1/urologia/09.webp",
  );
  // Browsing stays original; only selected-cover preview/current summary is tinted.
  expect(dialog.querySelector(".summary-gallery-tile .summary-cover-tint")).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar capa" }));
  await waitFor(() =>
    expect(mock.rpc).toHaveBeenCalledWith("summary_cover_save_v2", {
      p_summary_id: row.id,
      p_expected_revision: 0,
      p_design: 9,
      p_tone: 7,
      p_image_path: null,
      p_cover_area: "urologia",
      p_cover_original: false,
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const card = screen.getByRole("button", { name: "Abrir resumo Arritmias" });
  expect(card.querySelector("img")).toHaveAttribute(
    "src",
    "/summary-cover-gallery/v1/urologia/09.webp",
  );
  expect(card.querySelector(".summary-cover-title")).toHaveTextContent("Arritmias");
});

it("reset returns to default design/own area/original without mutating summary; unknown area has vector fallback", async () => {
  const onClose = vi.fn();
  const fallback = { ...row, area: "Área futura" };
  const saved: SummaryCover = {
    summary_id: row.id,
    design: 4,
    tone: 8,
    revision: 3,
    updated_at: "now",
    image_path: null,
    cover_area: "urologia",
    cover_original: false,
  };
  withClient(<CoverEditor row={fallback} cover={saved} userId="owner" onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  const expected = defaultSummaryCover(row.id);
  await waitFor(() =>
    expect(mock.rpc).toHaveBeenCalledWith("summary_cover_save_v2", {
      p_summary_id: row.id,
      p_expected_revision: 3,
      p_design: expected.design,
      p_tone: expected.tone,
      p_image_path: null,
      p_cover_area: null,
      p_cover_original: true,
    }),
  );
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  cleanup();
  const { container } = withClient(
    <SummaryCoverShelf rows={[fallback]} userId={null} onOpen={vi.fn()} />,
  );
  expect(container.querySelector(".summary-cover-face svg")).toBeInTheDocument();
  expect(container.querySelector(".summary-cover-face img")).toBeNull();
});
