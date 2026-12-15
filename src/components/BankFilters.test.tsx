import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BankFilters } from "./BankFilters";

describe("Filtros dos bancos", () => {
  it("mantém filtros no fluxo a partir de 768 px", () => {
    render(<BankFilters trigger="Mais filtros">Tipo</BankFilters>);
    const summary = screen.getByText("Mais filtros");
    fireEvent.click(summary);
    expect(summary.closest("details")).toHaveAttribute("open");
  });

  it("abre a folha no celular e devolve o foco com Escape", async () => {
    const width = window.innerWidth;
    try {
      window.innerWidth = 390;
      render(
        <BankFilters trigger="Mais filtros">
          <button>Tipo</button>
        </BankFilters>,
      );
      const trigger = screen.getByRole("button", { name: "Mais filtros" });
      fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: "Mais filtros" });
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      window.innerWidth = width;
    }
  });
});
