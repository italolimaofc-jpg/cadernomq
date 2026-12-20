import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TutorialDialog, OPEN_TUTORIAL_EVENT, TUTORIAL_KEY } from "@/components/TutorialDialog";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, ...props }: { to: string; children: ReactNode; onClick?: () => void }) => <a href={to} {...props} />,
}));

describe("Guia do Usuário", () => {
  beforeEach(() => localStorage.removeItem(TUTORIAL_KEY));
  afterEach(cleanup);

  it("convida sem abrir na primeira visita, salva o fechamento e pode ser reaberto pelo menu", () => {
    const { unmount } = render(<TutorialDialog />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dispensar convite" }));
    expect(localStorage.getItem(TUTORIAL_KEY)).toBe("1");
    unmount();
    render(<TutorialDialog />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Abrir Guia do Usuário")).not.toBeInTheDocument();
    fireEvent(window, new Event(OPEN_TUTORIAL_EVENT));
    expect(screen.getByRole("heading", { name: "Guia do Usuário" })).toBeInTheDocument();
  });

  it("mostra captura, instruções e destino; só monta o vídeo sob demanda", () => {
    render(<TutorialDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir Guia do Usuário" }));
    fireEvent.click(screen.getByRole("button", { name: "Como importar questões" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "/tutorial/importar-json.webp?v=2");
    expect(within(dialog).getByText(/Abra a aba Importar JSON/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Confira o total, a área e o assunto/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Abrir Adicionar questão" })).toHaveAttribute("href", "/adicionar");
    expect(dialog.querySelector("video")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Assistir ao vídeo" }));
    expect(dialog.querySelector("video")).toHaveAttribute("src", "/tutorial/importar-json.mp4?v=2");
    fireEvent.click(within(dialog).getByRole("button", { name: "Todas as aulas" }));
    expect(dialog.querySelector("video")).toBeNull();
    expect(within(dialog).getByRole("heading", { name: "Guia do Usuário" })).toBeInTheDocument();
  });
});
