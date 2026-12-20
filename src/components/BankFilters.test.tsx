import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BankFilters, BankListControls } from "./BankFilters";

describe("Filtros dos bancos", () => {
  it("mantém filtros no fluxo a partir de 768 px", () => {
    render(
      <BankFilters primary="Área" count={0} trigger="Mais filtros">
        Tipo
      </BankFilters>,
    );
    const summary = screen.getByText("Mais filtros");
    fireEvent.click(summary);
    expect(summary.closest("details")).toHaveAttribute("open");
  });

  it("abre a folha no celular e devolve o foco com Escape", async () => {
    const width = window.innerWidth;
    try {
      window.innerWidth = 390;
      render(
        <>
          <BankFilters
            primary="Área"
            count={1}
            trigger="Mais filtros"
            applied={<button>Remover área</button>}
          >
            <button>Tipo</button>
          </BankFilters>
          <BankListControls heading="6 resultados" order={<button>Ordenar</button>}>
            Selecionar todas
          </BankListControls>
        </>,
      );
      expect(screen.getByText("6 resultados")).toBeVisible();
      expect(screen.getByText("Ordenar").closest("details")).not.toHaveAttribute("open");
      fireEvent.click(screen.getByText("Opções da lista"));
      expect(screen.getByText(/Selecionar todas/)).toBeVisible();
      expect(screen.queryByText("Área")).not.toBeInTheDocument();
      expect(screen.getByText("Remover área")).toBeVisible();
      const trigger = screen.getByRole("button", { name: "Filtros (1)" });
      fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: "Filtros" });
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      window.innerWidth = width;
    }
  });
});
