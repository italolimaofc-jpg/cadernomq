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
  expect(await screen.findByText("Você completou 1 de 1 metas")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));
  const form = within(await screen.findByRole("dialog"));
  fireEvent.change(form.getByLabelText("Área"), { target: { value: "Pediatria" } });
  fireEvent.change(form.getByLabelText("Assunto"), { target: { value: "Asma" } });
  fireEvent.click(form.getByRole("button", { name: "Publicar meta" }));
  await waitFor(() =>
    expect(M.rpc).toHaveBeenCalledWith(
      "study_competition_create_goal",
      expect.objectContaining({ p_area: "Pediatria", p_subject: "Asma", p_bonus: 50 }),
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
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
