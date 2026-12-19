import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { StudyDeckEditor } from "@/components/StudyDeckEditor";

vi.mock("@/lib/use-study-material-catalog", () => ({
  useStudyMaterialCatalog: () => ({
    facets: [
      { kind: "subject", parent: "Pediatria", value: "Vacinas" },
      { kind: "subject", parent: "Cardiologia", value: "Arritmias" },
    ],
    pending: false,
    partial: false,
    retry: () => {},
  }),
}));

it("edita o vínculo do baralho somente quando o usuário salva", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <StudyDeckEditor
      deck={{ name: "Meu baralho", description: null, area: "Pediatria", subject: "Vacinas" }}
      onSave={onSave}
      onCancel={vi.fn()}
    />,
  );
  expect(screen.getByRole("combobox", { name: "Área" })).toHaveValue("Pediatria");
  fireEvent.change(screen.getByRole("combobox", { name: "Área" }), {
    target: { value: "Cardiologia" },
  });
  expect(screen.queryByRole("option", { name: "Vacinas" })).not.toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Assunto (opcional)" })).toHaveValue("Sem assunto");
  fireEvent.change(screen.getByRole("combobox", { name: "Assunto (opcional)" }), {
    target: { value: "Arritmias" },
  });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith({
      name: "Meu baralho",
      description: null,
      area: "Cardiologia",
      subject: "Arritmias",
    }),
  );
});
