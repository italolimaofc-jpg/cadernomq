import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DashboardErrorCards } from "@/components/DashboardErrorCards";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: { to: string; search: Record<string, string | undefined>; children: ReactNode }) => (
    <a href={to + "?" + new URLSearchParams(Object.entries(search).filter((entry): entry is [string, string] => entry[1] !== undefined))}>{children}</a>
  ),
}));

afterEach(cleanup);
const rows = [
  { id: "p1", area: "Pediatria", subject: "Infecções" },
  { id: "p2", area: "Pediatria", subject: "Infecções" },
  { id: "p3", area: "Pediatria", subject: "Crescimento" },
  { id: "d1", area: "Dermatologia", subject: "Infecções" },
];

it("conta toda a fila e abre apenas o par de área e assunto escolhido no banco atual", () => {
  render(<DashboardErrorCards bank="publico" rows={rows} status="ready" />);
  expect(screen.getByText("4 questões para revisar")).toBeVisible();
  const area = screen.getByRole("combobox", { name: "Área" });
  const subject = screen.getByRole("combobox", { name: "Assunto" });
  expect(subject).toBeDisabled();
  fireEvent.change(area, { target: { value: '"Pediatria"' } });
  expect(screen.getByText("3 questões para revisar")).toBeVisible();
  fireEvent.change(subject, { target: { value: '"Infecções"' } });
  expect(screen.getByText("2 questões para revisar")).toBeVisible();
  const link = screen.getByRole("link", { name: "Abrir questões" });
  const url = new URL(link.getAttribute("href")!, window.location.origin);
  expect(url.pathname).toBe("/erros");
  expect(Object.fromEntries(url.searchParams)).toEqual({ bank: "publico", area: "Pediatria", subject: "Infecções" });
  fireEvent.change(area, { target: { value: '"Dermatologia"' } });
  expect(subject).toHaveValue("");
  expect(screen.getByText("1 questão para revisar")).toBeVisible();
});

it("mostra estado vazio sem criar ou sugerir cartões temporários", () => {
  render(<DashboardErrorCards bank="privado" rows={[]} status="ready" />);
  expect(screen.getByText("Nenhuma questão pendente de revisão neste banco.")).toBeVisible();
  expect(screen.queryByRole("link", { name: "Abrir questões" })).not.toBeInTheDocument();
});
