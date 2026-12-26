import { it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReviewSettings } from "@/components/ReviewSettings";
import { getReviewCfg, waitMs } from "@/lib/review";
import { groupStudyMaterials } from "@/lib/study-navigation";
import { readFileSync } from "node:fs";
it("sincroniza os controles e preserva o intervalo", () => {
  const view = render(
    <>
      <ReviewSettings />
      <ReviewSettings />
    </>,
  );
  const [a, b, c, d] = screen.getAllByRole("combobox") as HTMLSelectElement[];
  fireEvent.change(a!, { target: { value: "5" } });
  fireEvent.change(d!, { target: { value: "72" } });
  expect([c!.value, b!.value]).toEqual(["5", "72"]);
  view.unmount();
  expect(getReviewCfg()).toEqual({ goal: 5, gapH: 72 });
  expect(waitMs({ streak: 1, streakAt: 10 } as Parameters<typeof waitMs>[0], 72, 10)).toBe(
    259200000,
  );
});
it("une fontes sem colidir especialidades", () => {
  const topic = { parent: "Pneumologia", kind: "subject", value: "Neoplasias pulmonares", n: 23 };
  const rows = groupStudyMaterials([{ area: topic.parent, subject: topic.value }], [], {
    publicTopics: [topic, { ...topic, parent: "Cirurgia" }],
    privateTopics: [{ ...topic, n: 1 }],
  });
  expect(rows).toHaveLength(2);
  expect(rows[1]?.subjects).toEqual([
    { name: topic.value, summaries: 1, flashcards: 0, privateCount: 1, publicCount: 23 },
  ]);
});
it("delimita campos nos dois temas", () => {
  const css = readFileSync("src/styles/tokens.css", "utf8");
  function lum(hex: string) {
    return hex.match(/../g)!.reduce((sum, p, i) => {
      const v = parseInt(p, 16) / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      );
    }, 0.05);
  }
  for (const [fg, bg] of [
    ["858593", "1E1E24"],
    ["826d78", "fbf7f6"],
  ] as const) {
    expect(css).toContain("--input: #" + fg);
    expect(Math.max(lum(fg) / lum(bg), lum(bg) / lum(fg))).toBeGreaterThan(3);
  }
});

import { useStudyMode } from "@/hooks/use-study-mode";
import { ConfirmAction } from "@/components/ConfirmAction";
it("muda posição e volta à lista sem enviar resposta", () => {
  function Harness() {
    const state = useStudyMode("q", 3000, 25);
    return state.controls(state.pick);
  }
  render(<Harness />);
  fireEvent.click(screen.getByText("Resolver uma por vez"));
  expect(screen.getByRole("status")).toHaveTextContent("26 de 3000");
  fireEvent.click(screen.getByText("Próxima"));
  expect(screen.getByRole("status")).toHaveTextContent("27 de 3000");
  fireEvent.click(screen.getByText("Voltar à lista"));
  expect(screen.getByText("Resolver uma por vez")).toBeVisible();
});
it("abre confirmação com cancelamento seguro", async () => {
  let n = 0;
  render(
    <ConfirmAction action={async () => n++} label="Remover" scope="3 questões do Meu Banco." />,
  );
  fireEvent.click(screen.getByText("Remover"));
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("3 questões");
  expect(screen.getByText("Cancelar")).toHaveFocus();
  fireEvent.click(screen.getByText("Cancelar"));
  expect(n).toBe(0);
});

it("mantém o reset administrativo como ação pessoal com confirmação explícita", async () => {
  let count = 0;
  render(<ConfirmAction presentation="admin" label="Resetar progresso" scope="Apagar seu progresso em 3 questões do Banco Público." action={async () => count++} />);
  fireEvent.click(screen.getByRole("button", { name: "Resetar progresso" }));
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("seu progresso");
  expect(count).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(count).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Resetar progresso" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
  expect(count).toBe(1);
});
