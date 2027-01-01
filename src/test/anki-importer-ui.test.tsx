// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DeckImporter } from "@/components/DeckImporter";
const card = {
  front: "Pergunta",
  back: "Resposta",
  area: "Cardiologia",
  subject: "Arritmias",
  tags: ["teste"],
  difficulty: null,
};
const first = { deck: "Med", cards: [card], images: [], duplicates: 0 };
const second = {
  deck: "Med::Sub",
  cards: [{ ...card, front: "Outra pergunta" }],
  images: [],
  duplicates: 0,
};
vi.mock("@/lib/anki-reader", () => ({
  readAnkiPackage: async () => ({
    decks: [first, second],
    skipped: 1,
    reasons: { Áudio: 1 },
    total: 3,
    duplicates: 0,
  }),
}));
vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({
    facets: [{ kind: "subject", parent: "Cardiologia", value: "Arritmias" }],
    pending: false,
    partial: false,
    retry: () => {},
  }),
}));
it("exige confirmação da prévia e da perda explícita; importa subbaralhos separadamente", async () => {
  const onCreate = vi.fn().mockResolvedValueOnce("a").mockResolvedValueOnce("b"),
    onImport = vi.fn().mockResolvedValue(undefined);
  const { container } = render(<DeckImporter decks={[]} onCreate={onCreate} onImport={onImport} />);
  expect(screen.getByRole("button", { name: "Enviar Anki (.apkg)" })).toBeInTheDocument();
  fireEvent.change(container.querySelector('input[accept=".apkg"]')!, {
    target: { files: [new File(["dummy"], "example.apkg")] },
  });
  await screen.findByText("Med", { selector: "em" });
  expect(onCreate).not.toHaveBeenCalled();
  expect(onImport).not.toHaveBeenCalled();
  const confirm = screen.getByRole("button", { name: "Confirmar importação" });
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Confirmo que os cartões/ }));
  fireEvent.click(confirm);
  await screen.findByText("Sub", { selector: "em" });
  expect(onCreate).toHaveBeenCalledWith("Med", { area: "Cardiologia", subject: "Arritmias" }, ["Med"]);
  expect(onImport).toHaveBeenCalledWith("a", first);
  expect(onImport).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Confirmar importação" }));
  await waitFor(() => expect(onImport).toHaveBeenCalledWith("b", second));
  expect(onCreate).toHaveBeenCalledTimes(2);
  expect(onCreate).toHaveBeenCalledWith("Sub", { area: "Cardiologia", subject: "Arritmias" }, ["Med","Sub"]);
});
