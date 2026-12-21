import { studyIconStorageKey, studyIconTargetKey } from "@/lib/study-icons";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StudyCatalog } from "@/components/StudyCatalog";
import { studySlug } from "@/lib/study-navigation";

const fixture = vi.hoisted(() => ({
  user: "u1",
  tab: "resumo",
  secao: undefined as string | undefined,
  files: [] as { user_id: string; area: string; subject: string }[],
  summaries: [
    {
      id: "s1",
      user_id: "u1",
      title: "Resumo de asma",
      area: "Pediatria",
      subject: "Asma",
      updated_at: "2026-01-01",
      is_public: false,
    },
  ],
  rows: {
    flashcard_decks: [
      {
        id: "d1",
        user_id: "u1",
        name: "Baralho de vacinas",
        area: "Pediatria",
        subject: "Vacinas",
      },
      {
        id: "d2",
        user_id: "u2",
        name: "Baralho de outra conta",
        area: "Hematologia",
        subject: "Anemias",
      },
      { id: "d3", user_id: "u1", name: "Baralho vazio", area: "Cirurgia", subject: "Hérnias" },
    ],
    flashcards: [
      { deck_id: "d1", user_id: "u1", area: "Neonatologia", subject: "Hipoglicemia" },
      { deck_id: "d1", user_id: "u1", area: "Pediatria", subject: "Vacinas" },
      { deck_id: "d2", user_id: "u2", area: "Hematologia", subject: "Anemias" },
    ],
  },
  eq: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => ({ tab: fixture.tab, secao: fixture.secao }) }),
  useNavigate: () => vi.fn(),
  Link: ({
    to,
    params,
    search: _search,
    children,
    ...props
  }: {
    to: string;
    params?: Record<string, string>;
    search?: unknown;
    children: React.ReactNode;
  }) => (
    <a href={to.replace(/\$(\w+)/g, (_, key) => params?.[key] ?? "")} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: fixture.user } } }) }));
vi.mock("@/lib/summary-catalog", () => ({
  SUMMARY_PAGE_SIZE: 25,
  useSummaryCatalog: (id: string, ownOnly: boolean) => ({
    data: ownOnly ? fixture.summaries.filter((row) => row.user_id === id) : fixture.summaries,
  }),
  useInvalidateSummaryCatalog: () => vi.fn(),
  useSummaryDetail: () => ({}),
  useSummaryExcerpts: () => ({}),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: keyof typeof fixture.rows) => ({
      select: () => ({
        eq: (field: string, id: string) => {
          fixture.eq(table, field, id);
          const result = {
            order: () => result,
            range: () => result,
            abortSignal: async () => ({
              data: fixture.rows[table].filter((row) => field === "user_id" && row.user_id === id),
              error: null,
            }),
          };
          return result;
        },
      }),
    }),
  },
}));
vi.mock("@/components/SummaryEditor", () => ({
  SummaryEditor: ({
    defaultArea,
    defaultSubject,
  }: {
    defaultArea: string;
    defaultSubject: string;
  }) => (
    <p>
      {defaultArea} / {defaultSubject}
    </p>
  ),
}));
vi.mock("@/components/SummaryReader", () => ({ SummaryReader: () => null }));
vi.mock("@/components/SummaryWorkspace", () => ({
  SummaryWorkspace: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
}));
vi.mock("@/components/StudyTopicQuestions", () => ({
  StudyTopicQuestions: ({ area, subject }: { area: string; subject: string }) => (
    <p>
      {area} / {subject}
    </p>
  ),
}));

vi.mock("@/lib/study-pdfs", () => ({
  studyPdfTopicsKey: (id: string) => ["study-pdf-topics", id],
  listStudyPdfTopics: async (id: string) => fixture.files.filter((row) => row.user_id === id),
}));
vi.mock("@/components/StudyPdfLibrary", () => ({
  StudyPdfLibrary: ({ scope }: { scope: { area: string; subject?: string } }) => (
    <p>
      PDFs de {scope.area}
      {scope.subject ? " / " + scope.subject : ""}
    </p>
  ),
}));

const pediatria = studySlug("Pediatria");
const topic = (name: string) => ({ areaSlug: pediatria, subjectSlug: studySlug(name) });

function renderCatalog(props: Parameters<typeof StudyCatalog>[0] = {}) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <StudyCatalog {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  fixture.tab = "resumo";
  fixture.secao = undefined;
  fixture.files = [];
  fixture.user = "u1";
  fixture.eq.mockClear();
});

describe("Área de Estudo privada", () => {
  it("agrupa usando a classificação do baralho e não mostra área de baralho vazio nem de outra conta", async () => {
    renderCatalog();
    const areas = await screen.findByRole("list", { name: "Áreas" });
    expect(within(areas).getAllByRole("link")).toHaveLength(1);
    expect(
      within(areas).getByRole("link", { name: /Pediatria 1 resumo · 2 flashcards/ }),
    ).toHaveAttribute("href", `/area-estudo/${pediatria}`);
    expect(fixture.eq).toHaveBeenCalledWith("flashcards", "user_id", "u1");
    expect(fixture.eq).toHaveBeenCalledWith("flashcard_decks", "user_id", "u1");
    expect(screen.getByRole("link", { name: "Comunidade" })).toHaveAttribute("href", "/comunidade");
    expect(screen.queryByText("Resumo de asma")).not.toBeInTheDocument();
  });

  it("abre os assuntos certos pelo endereço da área", async () => {
    renderCatalog({ areaSlug: pediatria });
    const subjects = await screen.findByRole("list", { name: "Assuntos" });
    expect(within(subjects).getByRole("link", { name: /Asma 1 resumo/ })).toHaveAttribute(
      "href",
      `/area-estudo/${pediatria}/${studySlug("Asma")}`,
    );
    expect(
      within(subjects).getByRole("link", { name: /Vacinas 0 resumos · 2 flashcards/ }),
    ).toBeInTheDocument();
  });

  it("pré-seleciona tema para novo resumo sem mostrar filtros de área e assunto", async () => {
    renderCatalog(topic("Asma"));
    await screen.findByText("Resumo de asma");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo resumo" }));
    expect(screen.getByText("Pediatria / Asma")).toBeInTheDocument();
  });

  it("reusa as rotas de baralho e estudo a partir do tema", async () => {
    fixture.tab = "flashcards";
    renderCatalog(topic("Vacinas"));
    expect(
      await screen.findByRole("link", { name: "Abrir baralho Baralho de vacinas" }),
    ).toHaveAttribute("href", "/flashcards/d1");
    expect(
      screen.getByRole("link", { name: "Estudar baralho Baralho de vacinas" }),
    ).toHaveAttribute("href", "/flashcards/estudar/d1");
    expect(screen.queryByText("Resumo de asma")).not.toBeInTheDocument();
  });

  it("avisa sobre endereço inválido e oferece retorno à área", async () => {
    renderCatalog(topic("Assunto inválido"));
    expect(await screen.findByText("Assunto não encontrado nesta área.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar aos assuntos da área" })).toHaveAttribute(
      "href",
      `/area-estudo/${pediatria}`,
    );
  });

  it("oferece a criação inicial quando a conta não possui materiais", async () => {
    fixture.user = "u3";
    renderCatalog();
    expect(
      await screen.findByRole("button", { name: "Criar primeiro resumo" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Resumo de asma")).not.toBeInTheDocument();
  });
});

it("personaliza o ícone de uma área sem abrir o card e restaura o padrão após recarregar", async () => {
  const first = renderCatalog();
  const button = await screen.findByRole("button", { name: "Alterar ícone da área Pediatria" });
  const area = { area: "Pediatria" };
  const badge = button.querySelector("[data-study-icon]")!;
  expect(badge).toHaveAttribute("data-study-icon", "baby");
  expect(button.closest("a")).toBeNull();
  fireEvent.click(badge);
  const picker = screen.getByRole("dialog");
  fireEvent.click(within(picker).getByRole("button", { name: "Olhos / visão" }));
  fireEvent.click(within(picker).getByRole("button", { name: "Salvar ícone" }));
  expect(button.querySelector("[data-study-icon]")).toHaveAttribute("data-study-icon", "eye");
  expect(localStorage.getItem(studyIconStorageKey(fixture.user))).toBe(
    JSON.stringify({ [studyIconTargetKey(area)]: "eye" }),
  );
  first.unmount();

  renderCatalog();
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Alterar ícone da área Pediatria" })
        .querySelector("[data-study-icon]"),
    ).toHaveAttribute("data-study-icon", "eye"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Alterar ícone da área Pediatria" }));
  fireEvent.click(screen.getByRole("button", { name: "Restaurar padrão" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(
    screen
      .getByRole("button", { name: "Alterar ícone da área Pediatria" })
      .querySelector("[data-study-icon]"),
  ).toHaveAttribute("data-study-icon", "baby");
});

it("permite mudar o ícone do assunto sem mudar o ícone da área", async () => {
  renderCatalog({ areaSlug: pediatria });
  const button = await screen.findByRole("button", { name: "Alterar ícone do assunto Vacinas" });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Prevenção" }));
  fireEvent.click(screen.getByRole("button", { name: "Salvar ícone" }));
  expect(
    screen
      .getByRole("button", { name: "Alterar ícone do assunto Vacinas" })
      .querySelector("[data-study-icon]"),
  ).toHaveAttribute("data-study-icon", "prevention");
  expect(
    screen
      .getByRole("button", { name: "Alterar ícone da área Pediatria" })
      .querySelector("[data-study-icon]"),
  ).toHaveAttribute("data-study-icon", "baby");
});

it("mostra quatro abas na ordem pedida e abre os PDFs de um assunto que só tem arquivos", async () => {
  fixture.tab = "arquivos";
  fixture.files = [
    { user_id: "u1", area: "Pediatria", subject: "Bronquiolite" },
    { user_id: "u2", area: "Pediatria", subject: "Otite" },
  ];
  renderCatalog(topic("Bronquiolite"));
  expect(await screen.findByText("PDFs de Pediatria / Bronquiolite")).toBeVisible();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Resumos",
    "Arquivos",
    "Flashcards",
    "Questões",
  ]);
  expect(screen.getByRole("tab", { name: "Arquivos" })).toHaveAttribute("aria-selected", "true");
});

it("permite abrir os arquivos vinculados apenas à área", async () => {
  fixture.secao = "arquivos";
  fixture.files = [{ user_id: "u1", area: "Radiologia", subject: "" }];
  renderCatalog({ areaSlug: studySlug("Radiologia") });
  expect(await screen.findByText("PDFs de Radiologia")).toBeVisible();
  expect(screen.getByRole("link", { name: "Voltar aos assuntos" })).toBeVisible();
});

it("inclui área e assunto com apenas PDF e não inclui o PDF de outra conta", async () => {
  fixture.files = [
    { user_id: "u1", area: "Radiologia", subject: "Tomografia" },
    { user_id: "u2", area: "Pneumologia", subject: "Câncer de pulmão" },
  ];
  renderCatalog();
  const areas = await screen.findByRole("list", { name: "Áreas" });
  expect(await within(areas).findByRole("link", { name: /Radiologia.*1 arquivo/ })).toBeVisible();
  expect(within(areas).queryByRole("link", { name: /Pneumologia/ })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Todos os arquivos" })).toBeVisible();
});
