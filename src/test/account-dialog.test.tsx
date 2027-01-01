import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardRef, type AnchorHTMLAttributes } from "react";
import { AccountDialog } from "@/components/AccountDialog";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; reloadDocument?: boolean }>(
    function Link({ to, reloadDocument: _reload, onClick, ...props }, ref) {
      return <a ref={ref} href={to} {...props} onClick={event => { event.preventDefault(); onClick?.(event); navigate(to); }} />;
    },
  ),
}));
vi.mock("@/lib/study-groups", () => ({ groupRpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

function setup(overrides: Partial<React.ComponentProps<typeof AccountDialog>> = {}) {
  const props = {
    open: true, onOpenChange: vi.fn(), onCloseAutoFocus: vi.fn(),
    owner: "fixture", identity: { display_name: "Marina Alves", bio: "Medicina", avatar_path: null },
    email: "marina@example.test", offline: false, loadingIdentity: false, identityError: false,
    isAdmin: false, isOwner: false, onSwitchAccount: vi.fn(), onSignOut: vi.fn(), ...overrides,
  };
  render(<QueryClientProvider client={new QueryClient()}><AccountDialog {...props} /></QueryClientProvider>);
  return props;
}
afterEach(() => { cleanup(); navigate.mockClear(); });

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
  it("omite bio vazia e a seção administrativa para conta comum", () => {
    setup({ identity: { display_name: "Marina Alves", bio: "  " } });
    expect(screen.queryByRole("region", { name: "Administração" })).not.toBeInTheDocument();
    for (const name of ["Erros reportados", "Monitoramento", "Administradores"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });
  it("admin tem somente os acessos administrativos habituais; clicar fecha a conta", () => {
    const props = setup({ isAdmin: true });
    expect(screen.getByRole("link", { name: "Erros reportados" })).toHaveAttribute("href", "/relatos");
    const monitor = screen.getByRole("link", { name: "Monitoramento" });
    expect(monitor).toHaveAttribute("href", "/monitoramento");
    expect(screen.queryByRole("link", { name: "Administradores" })).not.toBeInTheDocument();
    fireEvent.click(monitor);
    expect(navigate).toHaveBeenCalledWith("/monitoramento");
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });
  it("owner mantém a ação exclusiva Administradores; permissões são independentes", () => {
    setup({ isOwner: true });
    expect(screen.getByRole("link", { name: "Administradores" })).toHaveAttribute("href", "/admins");
    expect(screen.queryByRole("link", { name: "Monitoramento" })).not.toBeInTheDocument();
  });
  it("owner/admin mantém todas as três ações; trocar conta usa callback original", () => {
    const props = setup({ isAdmin: true, isOwner: true });
    expect(within(screen.getByRole("region", { name: "Administração" })).getAllByRole("link")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Trocar conta" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSwitchAccount).toHaveBeenCalledTimes(1);
    expect(props.onSignOut).not.toHaveBeenCalled();
  });
  it("Sair fecha a conta e chama somente callback de saída", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
    expect(props.onSwitchAccount).not.toHaveBeenCalled();
  });
  it("offline mantém e-mail e ações existentes, sem edição de perfil", () => {
    setup({ offline: true, identity: undefined });
    expect(screen.getByText("marina@example.test")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Editar perfil" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sair" })).toBeVisible();
  });
});
