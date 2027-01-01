import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { StudyGroups } from "@/components/StudyGroups";
import {
  parseGroupSearch,
  rememberGroupInviteAfterLogin,
  takeGroupInviteAfterLogin,
} from "@/lib/study-groups";
import { destinoInicialWeb } from "@/lib/entrada-web";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
const M = vi.hoisted(() => ({ rpc: vi.fn(), kit: vi.fn() }));
vi.mock("@/lib/study-groups", async (original) => ({
  ...(await original<object>()),
  groupRpc: M.rpc,
}));
vi.mock("@/lib/study-kits", async (original) => ({
  ...(await original<object>()),
  kitRpc: M.kit,
}));
vi.mock("@/lib/shared-kit-images", () => ({
  prepareStudyKitImages: async () => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    }),
    removeChannel: () => Promise.resolve(),
  },
}));
vi.mock("@/components/QuestionCard", () => ({
  QuestionCard: () => <div>Questão em estudo</div>,
}));
vi.mock("@/lib/public-bank", () => ({
  mapPublicQuestion: vi.fn(),
  usePublicQuestionMeta: () => ({
    data: [
      { kind: "area", value: "Pediatria", parent: "" },
      { kind: "subject", value: "Asma", parent: "Pediatria" },
    ],
    isPending: false,
    isError: false,
  }),
}));
vi.mock("@/lib/store", () => ({ grade: vi.fn() }));
const g = {
  id: "g",
  name: "Turma de Pediatria",
  description: "Estudos",
  role: "owner",
  members: 3,
  unread: 0,
  active: true,
};
type Nav = {
  group?: string | undefined;
  groupView?: "materials" | "goals" | "ranking" | undefined;
  groupInvite?: string | undefined;
};
function App({ initial }: { initial?: Nav }) {
  const [v, setV] = useState<Nav>(initial ?? {});
  return (
    <StudyGroups
      owner="autora"
      group={v.group}
      invite={v.groupInvite}
      view={v.groupView}
      change={setV}
    />
  );
}
function mount(initial?: Nav) {
  const c = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={c}>
      <App {...(initial ? { initial } : {})} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  M.rpc.mockReset();
  M.kit.mockReset();
  sessionStorage.clear();
});
it("cria um grupo e envia uma mensagem no chat", async () => {
  let created = false;
  let messages: object[] = [];
  M.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "study_group_discover") return [];
    if (name === "study_group_list") return created ? [g] : [];
    if (name === "study_group_create_with_mode") {
      created = true;
      return g.id;
    }
    if (name === "study_group_messages_list") return messages;
    if (name === "study_group_send") {
      messages = [
        {
          seq: 1,
          sender_id: "autora",
          author: "Ana",
          body: args["p_body"],
          reply_seq: null,
          pinned: false,
          created_at: "2026-12-21",
        },
      ];
      return 1;
    }
    if (name === "study_group_mark_read") return null;
    throw Error(name);
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Criar grupo" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Nome do grupo"), {
    target: { value: g.name },
  });
  expect(dialog.getByRole("radio", { name: /Convite com aprovação/ })).toBeChecked();
  fireEvent.click(dialog.getByRole("radio", { name: /Convite direto/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Criar grupo" }));
  await screen.findByText("Conversa do grupo");
  expect(M.rpc).toHaveBeenCalledWith(
    "study_group_create_with_mode",
    expect.objectContaining({ p_join_mode: "direct" }),
  );
  fireEvent.change(screen.getByLabelText("Escreva uma mensagem"), {
    target: { value: "Vamos estudar!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(await screen.findByText("Vamos estudar!")).toBeVisible();
  expect(M.rpc).toHaveBeenCalledWith(
    "study_group_send",
    expect.objectContaining({ p_group: g.id, p_body: "Vamos estudar!" }),
  );
});
it("seleciona material e não envia antes da autorização", async () => {
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list") return [g];
    if (name === "study_group_messages_list" || name === "study_group_materials_list") return [];
    if (name === "study_group_share") return 1;
    throw Error(name);
  });
  M.kit.mockResolvedValue([
    {
      id: "s",
      title: "Resumo de asma",
      area: "Pediatria",
      subject: "Asma",
      kind: "summary",
      available: true,
    },
  ]);
  mount({ group: g.id });
  await screen.findByText("Conversa do grupo");
  fireEvent.click(screen.getByRole("button", { name: "Compartilhar material" }));
  const d = within(await screen.findByRole("dialog"));
  fireEvent.click(d.getByRole("button", { name: "Resumos" }));
  fireEvent.click(await d.findByRole("button", { name: /Resumo de asma/ }));
  const send = d.getByRole("button", { name: "Enviar ao grupo" });
  expect(send).toBeDisabled();
  fireEvent.click(d.getByRole("checkbox", { name: /Autorizo compartilhar/ }));
  fireEvent.click(send);
  await waitFor(() =>
    expect(M.rpc).toHaveBeenCalledWith(
      "study_group_share",
      expect.objectContaining({
        p_group: g.id,
        p_kind: "summary",
        p_source: "s",
        p_allow_import: false,
      }),
    ),
  );
});
it("preserva o convite somente para retorno de login na própria origem", () => {
  const token = "abc00000-0000-4000-8000-000000000001";
  expect(parseGroupSearch({ groupInvite: token })).toMatchObject({
    groupInvite: token,
    groupTab: true,
  });
  rememberGroupInviteAfterLogin(window.location.origin + "/comunidade?groupInvite=" + token);
  expect(destinoInicialWeb("/", () => undefined, takeGroupInviteAfterLogin)).toEqual({
    to: "/comunidade",
    search: { groupInvite: token, groupTab: true },
    replace: true,
  });
  expect(takeGroupInviteAfterLogin()).toBeUndefined();
  rememberGroupInviteAfterLogin("https://other.example/comunidade?groupInvite=" + token);
  expect(takeGroupInviteAfterLogin()).toBeUndefined();
});

it("permite ao dono alterar o modo de entrada, com aviso de revogação", async () => {
  let mode = "approval";
  M.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "study_group_list") return [{ ...g, join_mode: mode }];
    if (name === "study_group_messages_list" || name === "study_group_members_list") return [];
    if (name === "study_group_set_join_mode") {
      mode = String(args["p_join_mode"]);
      return null;
    }
    throw Error(name);
  });
  mount({ group: g.id });
  fireEvent.click(await screen.findByRole("button", { name: "Gerenciar" }));
  const d = within(await screen.findByRole("dialog"));
  fireEvent.click(d.getByRole("radio", { name: /Convite direto/ }));
  expect(d.getByText(/revogará os convites existentes/)).toBeVisible();
  fireEvent.click(d.getByRole("button", { name: "Salvar modo de entrada" }));
  await waitFor(() =>
    expect(M.rpc).toHaveBeenCalledWith("study_group_set_join_mode", {
      p_group: g.id,
      p_join_mode: "direct",
    }),
  );
});

it("entra em um grupo público sem convite e exibe metas e classificação opcionais", async () => {
  const pub = { ...g, visibility: "public", competition_enabled: true };
  let joined = false;
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list") return joined ? [pub] : [];
    if (name === "study_group_discover") return joined ? [] : [pub];
    if (name === "study_group_join_public") {
      joined = true;
      return "Você entrou no grupo!";
    }
    if (name === "study_group_messages_list" || name === "study_group_members_list") return [];
    if (name === "study_competition_goals_today")
      return {
        day: "2026-12-22",
        goals: [
          {
            id: "x",
            day: "2026-12-22",
            kind: "question",
            area: "Pediatria",
            subject: "Asma",
            target: 10,
            progress: 10,
            bonus: 50,
          },
          {
            id: "f",
            day: "2026-12-22",
            kind: "deck",
            area: "Pediatria",
            subject: "Asma",
            target: 15,
            progress: 0,
            bonus: 15,
            source: "public",
          },
        ],
      };
    if (name === "study_competition_ranking")
      return {
        day: "2026-12-22",
        start: "2026-12-21",
        total: 1,
        me: { user_id: "autora", name: "Ana", avatar_path: null, points: 70, rank: 1 },
        podium: [{ user_id: "autora", name: "Ana", avatar_path: null, points: 70, rank: 1 }],
        items: [{ user_id: "autora", name: "Ana", avatar_path: null, points: 70, rank: 1 }],
      };
    if (name === "study_competition_create_goal") return "goal";
    throw Error(name);
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: /Explorar/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
  await screen.findByText("Conversa do grupo");
  expect(M.rpc).toHaveBeenCalledWith("study_group_join_public", { p_group: g.id });
  fireEvent.click(screen.getByRole("button", { name: "Metas" }));
  expect(await screen.findByText("Você completou 1 de 2 metas")).toBeVisible();
  expect(screen.getByText(/sorteadas automaticamente a cada dia/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Nova meta" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Classificação" }));
  expect(await screen.findByText("PÓDIO DA SEMANA")).toBeVisible();
  expect(screen.getByText("70 pontos")).toBeVisible();
});

it("organiza a caixa de entrada por conversas, pesquisa últimas mensagens e filtra não lidas", async () => {
  const a = {
    ...g,
    name: "Cardiologia",
    unread: 2,
    latest_author: "Marina",
    latest_preview: "Resumo de IC",
    latest_at: "2026-12-21T21:00:00Z",
  };
  const b = { ...g, id: "g2", name: "Neuroanatomia", unread: 0, role: "member" };
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list") return [a, b];
    if (name === "study_group_messages_list") return [];
    throw Error(name);
  });
  mount();
  expect(await screen.findByText("Marina: Resumo de IC")).toBeVisible();
  expect(screen.getByLabelText("2 mensagens não lidas")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Não lidas/ }));
  expect(screen.queryByText("Neuroanatomia")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Todas" }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar conversas" }), {
    target: { value: "Neuroanatomia" },
  });
  expect(screen.queryByText("Cardiologia")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Neuroanatomia/ }));
  expect(await screen.findByText("Conversa do grupo")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Alterar foto do grupo" })).not.toBeInTheDocument();
});

it("permite ao administrador abrir o editor de foto e mantém criação com foto opcional", async () => {
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list") return [g];
    if (name === "study_group_messages_list") return [];
    throw Error(name);
  });
  mount({ group: g.id });
  fireEvent.click(await screen.findByRole("button", { name: "Alterar foto do grupo" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByLabelText("Escolher foto do grupo")).toHaveAttribute(
    "accept",
    "image/jpeg,image/png,image/webp",
  );
  expect(dialog.getByRole("button", { name: "Salvar foto" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
  fireEvent.click(screen.getByRole("button", { name: "Criar grupo" }));
  expect(
    within(await screen.findByRole("dialog")).getByLabelText("Escolher foto do grupo"),
  ).toBeInTheDocument();
});

it("separa convites de configurações e só gera link após ação explícita", async () => {
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list")
      return [{ ...g, visibility: "private", join_mode: "approval" }];
    if (name === "study_group_messages_list") return [];
    if (name === "study_group_members_list")
      return [
        { id: "autora", name: "Ana", role: "owner", active: true, avatar_path: null },
        { id: "membro", name: "Lucas", role: "member", active: true, avatar_path: null },
      ];
    if (name === "study_group_invite") return "token-de-teste";
    if (name === "study_group_manage") return null;
    throw Error(name);
  });
  mount({ group: g.id });
  fireEvent.click(await screen.findByRole("button", { name: "Convidar" }));
  let d = within(await screen.findByRole("dialog", { name: "Convites do grupo" }));
  expect(d.queryByRole("switch")).not.toBeInTheDocument();
  expect(d.queryByText("Membros · 3")).not.toBeInTheDocument();
  expect(M.rpc.mock.calls.some(([name]) => name === "study_group_invite")).toBe(false);
  fireEvent.click(d.getByRole("button", { name: "Gerar convite" }));
  await waitFor(() =>
    expect(d.getByLabelText("Link do convite")).toHaveValue(
      window.location.origin + "/comunidade?groupInvite=token-de-teste",
    ),
  );
  fireEvent.click(d.getByRole("button", { name: "Revogar convites" }));
  await waitFor(() => expect(d.queryByLabelText("Link do convite")).not.toBeInTheDocument());
  fireEvent.click(d.getAllByRole("button", { name: "Fechar" })[0]!);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Gerenciar" }));
  d = within(await screen.findByRole("dialog", { name: "Configurações e membros" }));
  expect(d.queryByRole("button", { name: "Gerar convite" })).not.toBeInTheDocument();
  expect(d.queryByRole("button", { name: "Revogar convites" })).not.toBeInTheDocument();
  expect(d.getByRole("switch", { name: "Modo competição" })).toBeVisible();
  expect(await d.findByText("Lucas")).toBeVisible();
  expect(d.queryByRole("button", { name: "Ações de Ana" })).not.toBeInTheDocument();
  const menu = d.getByRole("button", { name: "Ações de Lucas" });
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Remover" }));
  expect(d.getByText("Confirma esta alteração de acesso ao grupo?")).toBeVisible();
  expect(
    M.rpc.mock.calls.some(
      ([name, args]) => name === "study_group_manage" && args?.p_action === "remove",
    ),
  ).toBe(false);
  fireEvent.click(d.getByRole("button", { name: "Confirmar" }));
  await waitFor(() =>
    expect(M.rpc).toHaveBeenCalledWith("study_group_manage", {
      p_group: g.id,
      p_action: "remove",
      p_user: "membro",
    }),
  );
});

it("envia com Enter e preserva espacos, quebras de linha e composicao de texto", async () => {
  let releaseSend!: (seq: number) => void;
  const pending = new Promise<number>((resolve) => { releaseSend = resolve; });
  const sent = () => M.rpc.mock.calls.filter(([name]) => name === "study_group_send");
  M.rpc.mockImplementation(async (name: string) => {
    if (name === "study_group_list") return [g];
    if (name === "study_group_messages_list") return [];
    if (name === "study_group_send") return pending;
    throw Error(name);
  });
  mount({ group: g.id });
  const input = await screen.findByLabelText("Escreva uma mensagem");
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(sent()).toHaveLength(0);
  fireEvent.change(input, { target: { value: "Bom dia" } });
  expect(fireEvent.keyDown(input, { key: " " })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Enter", shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true, keyCode: 229 })).toBe(true);
  expect(sent()).toHaveLength(0);
  fireEvent.change(input, { target: { value: "Bom dia\nVamos estudar." } });
  expect(input).toHaveAttribute("rows", "2");
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  fireEvent.keyDown(input, { key: "Enter", repeat: true });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(sent()).toHaveLength(1);
  expect(sent()[0]?.[1]).toMatchObject({ p_group: g.id, p_body: "Bom dia\nVamos estudar." });
  releaseSend(1);
  await waitFor(() => expect(input).toHaveValue(""));
});

it("mantem Enter como quebra de linha no teclado virtual e botao de envio funcional", async () => {
  const original = window.matchMedia.bind(window);
  const touch = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    ...original(query),
    matches: query === "(hover: none) and (pointer: coarse)",
  }));
  try {
    M.rpc.mockImplementation(async (name: string) => {
      if (name === "study_group_list") return [g];
      if (name === "study_group_messages_list") return [];
      if (name === "study_group_send") return 1;
      throw Error(name);
    });
    mount({ group: g.id });
    const input = await screen.findByLabelText("Escreva uma mensagem");
    fireEvent.change(input, { target: { value: "Mensagem" } });
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
    expect(M.rpc.mock.calls.some(([name]) => name === "study_group_send")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(input).toHaveValue(""));
    expect(M.rpc).toHaveBeenCalledWith("study_group_send", expect.objectContaining({ p_body: "Mensagem" }));
  } finally {
    touch.mockRestore();
  }
});
