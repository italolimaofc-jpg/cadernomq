import { forwardRef, type ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WebMenuDrawer, WebPrimaryNav, WebQuickLinks, WebBrandWordmark } from "@/components/WebStudyNavigation";

const fixture = vi.hoisted(() => ({
  location: {
    pathname: "/banco-publico",
    hash: "",
    search: {} as Record<string, unknown>,
    href: "/banco-publico",
  },
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: { select: (s: { location: typeof fixture.location }) => unknown }) =>
    select({ location: fixture.location }),
  Link: forwardRef<
    HTMLAnchorElement,
    {
      to: string;
      hash?: string;
      search?: Record<string, unknown>;
      children?: ReactNode;
      preload?: boolean;
      reloadDocument?: boolean;
      activeOptions?: unknown;
    }
  >(
    (
      { to, hash, search, children, preload, reloadDocument, activeOptions: _active, ...props },
      ref,
    ) => (
      <a
        ref={ref}
        href={
          to +
          (search && Object.keys(search).length
            ? "?" + new URLSearchParams(Object.entries(search).map(([k, v]) => [k, String(v)]))
            : "") +
          (hash ? "#" + hash : "")
        }
        data-preload={String(preload)}
        data-reload={String(reloadDocument)}
        {...props}
      >
        {children}
      </a>
    ),
  ),
}));
vi.mock("@/components/ProfileIdentity", () => ({ ProfileAvatar: () => <span>ÍL</span> }));
function mountDrawer(overrides: Partial<Parameters<typeof WebMenuDrawer>[0]> = {}) {
  const props = {
    offline: false,
    name: "Estudante",
    isAdmin: false,
    isOwner: false,
    onAccount: vi.fn(),
    onSettings: vi.fn(),
    onTutorial: vi.fn(),
    onSwitchAccount: vi.fn(),
    onSignOut: vi.fn(),
    ...overrides,
  };
  render(<WebMenuDrawer {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Todas as funções" }));
  return props;
}
describe("navegação direta na web", () => {
  it("restaura a marca linear sem fundo e mantém texto e símbolo no mesmo grupo", () => {
    const { container } = render(<WebBrandWordmark />);
    const mark = container.querySelector(".editorial-wordmark")!;
    expect(mark.querySelector("img")).toBeNull();
    expect(mark.querySelector(".editorial-brand-mark")).toHaveAttribute("fill", "none");
    expect(mark.querySelector(".editorial-brand-mark")).toHaveAttribute("stroke", "currentColor");
    expect(mark.textContent).toBe("Caderno.");
    expect(mark.children).toHaveLength(2);
  });
  it.each([false, true])(
    "mantem quatro links principais e atalhos diretos (mobile=%s)",
    (mobile) => {
      fixture.location = {
        pathname: "/comunidade",
        search: { groupTab: true },
        hash: "",
        href: "/comunidade?groupTab=true",
      };
      render(
        <>
          <WebPrimaryNav mobile={mobile} offline={false} />
          <WebQuickLinks offline={false} />
        </>,
      );
      const links = screen.getAllByRole("link");
      expect(links.map((l) => l.getAttribute("href"))).toEqual([
        "/painel",
        "/banco-publico",
        "/caderno",
        "/area-estudo",
        "/comunidade",
      ]);
      expect(screen.getByRole("link", { name: "Comunidade" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(links.every((l) => l.getAttribute("data-preload") === "false")).toBe(true);
    },
  );
  it("destaca a área ao estudar um assunto direto pelo link", () => {
    fixture.location = {
      pathname: "/area-estudo/pediatria/asma",
      search: {},
      hash: "",
      href: "/area-estudo/pediatria/asma",
    };
    render(<WebPrimaryNav mobile offline />);
    expect(screen.getByRole("link", { name: "Área de Estudos" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Painel" })).toHaveAttribute("data-reload", "true");
  });
  it("preserva rotas, filtros, grupos, atalhos de criação e permissões", async () => {
    fixture.location = { pathname: "/banco-publico", search: {}, hash: "", href: "/banco-publico" };
    mountDrawer();
    const d = within(await screen.findByRole("dialog", { name: "Menu" }));
    expect(d.getByRole("link", { name: "Meu Banco" })).toHaveAttribute("href", "/meu-banco");
    expect(d.getByRole("link", { name: "Simulados" })).toHaveAttribute("href", "/simulado");
    expect(d.getByRole("link", { name: "Revisão de erros" })).toHaveAttribute("href", "/erros");
    expect(d.getByRole("link", { name: "Flashcards" })).toHaveAttribute("href", "/flashcards");
    expect(d.getByRole("link", { name: "Meus cadernos" })).toHaveAttribute("href", "/caderno");
    expect(d.getByRole("link", { name: "Kits de estudo" })).toHaveAttribute(
      "href",
      "/area-estudo#kits-de-estudo",
    );
    expect(d.getByRole("link", { name: "Meus grupos" })).toHaveAttribute(
      "href",
      "/comunidade?groupTab=true",
    );
    expect(d.getByRole("link", { name: "Importar questões em JSON" })).toHaveAttribute(
      "href",
      "/adicionar#json",
    );
    expect(d.getByRole("link", { name: "Importar prova em PDF" })).toHaveAttribute(
      "href",
      "/meu-banco#pdf",
    );
    expect(d.getByRole("link", { name: "Novo resumo" })).toHaveAttribute(
      "href",
      "/area-estudo?novoResumo=true&tab=resumo",
    );
    expect(d.getByRole("link", { name: "Criar flashcards" })).toHaveAttribute(
      "href",
      "/flashcards/novo",
    );
    expect(d.queryByRole("link", { name: "Administradores" })).not.toBeInTheDocument();
    expect(d.queryByRole("link", { name: "Erros reportados" })).not.toBeInTheDocument();
    fireEvent.keyDown(d.getByRole("button", { name: "Fechar menu" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Todas as funções" })).toHaveFocus();
  });
  it("mostra apenas ações autorizadas e abre configurações depois de fechar", async () => {
    const props = mountDrawer({ isAdmin: true, isOwner: false });
    const d = within(await screen.findByRole("dialog"));
    expect(d.getByRole("link", { name: "Erros reportados" })).toHaveAttribute("href", "/relatos");
    expect(d.queryByRole("link", { name: "Administradores" })).not.toBeInTheDocument();
    fireEvent.click(d.getByRole("button", { name: "Configurações" }));
    await waitFor(() => expect(props.onSettings).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("não exibe ações de importação quando offline", async () => {
    mountDrawer({ offline: true });
    const d = within(await screen.findByRole("dialog"));
    expect(d.queryByRole("link", { name: "Importar questões em JSON" })).not.toBeInTheDocument();
    expect(d.getByRole("link", { name: "Flashcards" })).toHaveAttribute("data-reload", "true");
  });
});
