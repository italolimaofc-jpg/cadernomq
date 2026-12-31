import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CoverEditor, CoverLoadingImage, SummaryCoverShelf } from "@/components/SummaryCoverShelf";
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

it("shimmers only while decoding a cold cover, preserves its aspect ratio and does not force a lazy fetch", async () => {
  const { container } = render(<CoverLoadingImage src="/cold.webp" fallback={<svg data-fallback="" />} />);
  const image = container.querySelector("img")!;
  const skeleton = () => container.querySelector(".summary-cover-loading-skeleton");
  let finish!: () => void;
  const decode = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  Object.defineProperty(image, "decode", { value: decode });
  Object.defineProperty(image, "naturalWidth", { value: 768 });
  expect(image).toHaveAttribute("loading", "lazy");
  expect(image).toHaveAttribute("width", "768");
  expect(image).toHaveAttribute("height", "480");
  expect(image).toHaveAttribute("data-cover-loading");
  expect(skeleton()).toHaveAttribute("aria-hidden", "true");
  expect(decode).not.toHaveBeenCalled();
  fireEvent.load(image);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(skeleton()).not.toBeNull();
  await act(async () => finish());
  expect(skeleton()).toBeNull();
  expect(image).not.toHaveAttribute("data-cover-loading");
});

it("warm cached assets reveal without waiting for a load event; failed image replaces skeleton with vector", async () => {
  const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  const width = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(768);
  try {
    const { container, rerender } = render(
      <CoverLoadingImage key="/warm.webp" src="/warm.webp" fallback={<svg data-fallback="" />} />,
    );
    await waitFor(() => expect(container.querySelector(".summary-cover-loading-skeleton")).toBeNull());
    expect(container.querySelector("img")).not.toHaveAttribute("data-cover-loading");
    complete.mockReturnValue(false);
    width.mockReturnValue(0);
    rerender(<CoverLoadingImage key="/broken.webp" src="/broken.webp" fallback={<svg data-fallback="" />} />);
    expect(container.querySelector(".summary-cover-loading-skeleton")).not.toBeNull();
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector(".summary-cover-loading-skeleton")).toBeNull();
    expect(container.querySelector("svg[data-fallback]")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  } finally {
    complete.mockRestore();
    width.mockRestore();
  }
});

it("editor tiles and selected preview use the same skeleton, and filtering/removing errors stops shimmer", async () => {
  withClient(<CoverEditor row={row} userId="owner" onClose={vi.fn()} />);
  const dialog = await screen.findByRole("dialog");
  const tile = within(within(dialog).getByRole("region", { name: "Cardiologia" })).getByRole("button", { name: /^Cardiologia .* capa 1$/ });
  const preview = dialog.querySelector(".summary-cover-face-preview")!;
  expect(tile.querySelector(".summary-cover-loading-skeleton")).not.toBeNull();
  expect(preview.querySelector(".summary-cover-loading-skeleton")).not.toBeNull();
  fireEvent.error(tile.querySelector("img")!);
  expect(tile.querySelector(".summary-cover-loading-skeleton")).toBeNull();
  expect(tile.querySelector("svg")).toBeInTheDocument();
  fireEvent.error(preview.querySelector("img")!);
  expect(preview.querySelector(".summary-cover-loading-skeleton")).toBeNull();
  expect(preview.querySelector("svg")).toBeInTheDocument();
});