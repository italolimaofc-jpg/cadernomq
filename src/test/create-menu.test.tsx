import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CreateMenu } from "@/components/StudyNav";

vi.mock("@/lib/platform", () => ({ isNativeShell: false }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, hash, children, preload, ...props }: { to: string; hash?: string; children?: ReactNode; preload?: false }) => (
    <a {...props} href={to + (hash ? "#" + hash : "")} data-preload={String(preload)}>{children}</a>
  ),
  useRouterState: () => ({ pathname: "/banco-publico", search: {}, hash: "" }),
}));

describe("menu Criar da barra superior", () => {
  it("abre os seis atalhos imediatamente sem bloquear a página e sem prefetch", async () => {
    render(<><CreateMenu /><button>Controle do banco</button></>);
    const trigger = screen.getByRole("button", { name: "Criar ou importar" });
    expect(trigger).toHaveClass("hover:bg-brand-wine/60", "data-[state=open]:bg-brand-wine");
    fireEvent.keyDown(trigger, { key: "Enter" });
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveClass("animate-none!");
    expect(trigger).toHaveAttribute("data-state", "open");
    const entries = within(menu).getAllByRole("menuitem");
    expect(entries.map(e => e.textContent)).toEqual([
      "Adicionar questão", "Importar JSON", "Importar PDF", "Resumos e kits", "Criar flashcards", "Meus cadernos",
    ]);
    for (const e of entries) expect(e).toHaveAttribute("data-preload", "false");
    expect(screen.getByRole("button", { name: "Controle do banco" })).toBeVisible();
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(document.body).not.toHaveAttribute("data-scroll-locked");
    expect(entries[1]).toHaveAttribute("href", "/adicionar#json");
    expect(entries[4]).toHaveAttribute("href", "/flashcards/novo");
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveAttribute("data-state", "closed");
    expect(trigger).toHaveFocus();
  });
});
