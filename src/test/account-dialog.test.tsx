import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDialog } from "@/components/AccountDialog";
import { fetchMyProfileStats } from "@/components/ProfileStats";

const { rpc, abortSignal } = vi.hoisted(() => ({ rpc: vi.fn(), abortSignal: vi.fn() }));
vi.mock("@/lib/study-groups", () => ({ groupRpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

function fixture(overrides: Partial<React.ComponentProps<typeof AccountDialog>> = {}) {
  return {
    open: true, onOpenChange: vi.fn(), onCloseAutoFocus: vi.fn(),
    owner: "fixture", identity: { display_name: "Marina Alves", bio: "Medicina", avatar_path: null },
    email: "marina@example.test", offline: false, loadingIdentity: false, identityError: false,
    onSwitchAccount: vi.fn(), onSignOut: vi.fn(), ...overrides,
  };
}
function setup(overrides: Partial<React.ComponentProps<typeof AccountDialog>> = {}) {
  const props = fixture(overrides);
  const client = new QueryClient();
  const result = render(<QueryClientProvider client={client}><AccountDialog {...props} /></QueryClientProvider>);
  return { props, ...result, renderAccount: (next: Partial<React.ComponentProps<typeof AccountDialog>>) =>
    result.rerender(<QueryClientProvider client={client}><AccountDialog {...props} {...next} /></QueryClientProvider>) };
}
beforeEach(() => {
  rpc.mockReset();
  abortSignal.mockReset();
  abortSignal.mockResolvedValue({ data: { questions: 1234, accuracy: 78, flashcards: 56 }, error: null });
  rpc.mockReturnValue({ abortSignal });
});
afterEach(cleanup);

describe("Minha conta", () => {
  it("exibe nome, e-mail e bio reais do perfil, com botão de edição centralizado", () => {
    setup();
    const dialog = screen.getByRole("dialog", { name: "Minha conta" });
    expect(within(dialog).getByText("Marina Alves")).toBeVisible();
    expect(within(dialog).getByText("marina@example.test")).toBeVisible();
    expect(within(dialog).getByText("Medicina")).toBeVisible();
    const edit = within(dialog).getByRole("button", { name: "Editar perfil" });
    expect(edit).toHaveClass("justify-center", "min-h-11");
    fireEvent.click(edit);
    expect(within(dialog).getByLabelText("Nome de exibição")).toHaveValue("Marina Alves");
    expect(within(dialog).queryByText("Medicina", { selector: "p" })).not.toBeInTheDocument();
  });
  it("mostra as estatísticas próprias como o perfil de membro, em vez de Administração, mesmo com perfil privado", async () => {
    setup({ identity: { display_name: "Marina Alves", bio: "", is_public: false } });
    const section = screen.getByRole("region", { name: "Estatísticas" });
    expect(within(section).getByText("Questões")).toBeVisible();
    expect(within(section).getByText("Acertos")).toBeVisible();
    expect(within(section).getByTitle("Flashcards revisados")).toHaveTextContent("Flashcards");
    expect(await within(section).findByText("1.234")).toBeVisible();
    expect(within(section).getByText("78%")).toBeVisible();
    expect(within(section).getByText("56")).toBeVisible();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("caderno_my_profile_stats", { p_owner: "fixture" });
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(screen.queryByRole("region", { name: "Administração" })).not.toBeInTheDocument();
    for (const name of ["Erros reportados", "Monitoramento", "Administradores"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });
  it("carrega somente ao abrir e cancela uma consulta pendente quando o modal fecha", async () => {
    abortSignal.mockImplementation(() => new Promise(() => {}));
    const { renderAccount } = setup({ open: false });
    expect(rpc).not.toHaveBeenCalled();
    renderAccount({ open: true });
    expect(screen.getByRole("status")).toHaveTextContent("Carregando estatísticas.");
    expect(rpc).toHaveBeenCalledTimes(1);
    const signal = abortSignal.mock.calls[0]?.[0] as AbortSignal;
    renderAccount({ open: false });
    await waitFor(() => expect(signal.aborted).toBe(true));
  });
  it("não mostra números de uma conta anterior quando a conta muda", async () => {
    const { renderAccount } = setup();
    await screen.findByText("1.234");
    abortSignal.mockImplementation(() => new Promise(() => {}));
    renderAccount({ owner: "other-account" });
    expect(screen.queryByText("1.234")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando estatísticas.");
    expect(rpc).toHaveBeenLastCalledWith("caderno_my_profile_stats", { p_owner: "other-account" });
  });
  it("mostra ausência real de tentativas sem inventar porcentagem", async () => {
    abortSignal.mockResolvedValue({ data: { questions: 0, accuracy: null, flashcards: 0 }, error: null });
    setup();
    const section = screen.getByRole("region", { name: "Estatísticas" });
    expect(await within(section).findAllByText("0")).toHaveLength(2);
    expect(within(section).getByText("—")).toBeVisible();
    expect(within(section).queryByText("0%")).not.toBeInTheDocument();
  });
  it("permite tentar novamente sem mostrar zeros artificiais em caso de erro", async () => {
    abortSignal.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar as estatísticas.");
    expect(screen.getByRole("region", { name: "Estatísticas" })).not.toHaveTextContent("0%");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("78%")).toBeVisible();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("rejeita resposta malformada sem exibir valores fora dos limites", async () => {
    abortSignal.mockResolvedValue({ data: { questions: -1, accuracy: 999, flashcards: 3 }, error: null });
    await expect(fetchMyProfileStats("fixture", new AbortController().signal)).rejects.toThrow("Estatísticas indisponíveis.");
  });
  it("trocar conta fecha a conta e usa callback original", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Trocar conta" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSwitchAccount).toHaveBeenCalledTimes(1);
    expect(props.onSignOut).not.toHaveBeenCalled();
  });
  it("Sair fecha a conta e chama somente callback de saída", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
    expect(props.onSwitchAccount).not.toHaveBeenCalled();
  });
  it("offline mantém e-mail e ações existentes sem consulta ao servidor", () => {
    setup({ offline: true, identity: undefined });
    expect(screen.getByText("marina@example.test")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Editar perfil" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sair" })).toBeVisible();
    expect(screen.getByText("Conecte-se para atualizar suas estatísticas.")).toBeVisible();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("não consulta sem conta autenticada", () => {
    setup({ owner: undefined, identity: undefined });
    expect(rpc).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Estatísticas" })).not.toBeInTheDocument();
  });
});