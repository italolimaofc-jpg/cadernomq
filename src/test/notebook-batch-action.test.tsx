import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicBulkBar } from "@/components/PublicBulkBar";

const { saveQuestions } = vi.hoisted(() => ({ saveQuestions: vi.fn() }));
vi.mock("@/lib/store", () => ({ useSession: () => ({ session: { user: { id: "user" } } }) }));
vi.mock("@/lib/notebooks", () => ({
  useNotebooks: () => ({
    data: [
      { id: "default", name: "Questões salvas", isDefault: true },
      { id: "review", name: "Pediatria", isDefault: false },
    ],
  }),
  useNotebookActions: () => ({ saveQuestions }),
}));

describe("salvar seleção no caderno", () => {
  beforeEach(() => { saveQuestions.mockReset(); });
  afterEach(cleanup);

  it("permite a conta comum salvar a seleção sem controles de administração", async () => {
    saveQuestions.mockResolvedValue(undefined);
    render(<PublicBulkBar ids={["a", "b"]} onDone={() => {}} adminActions={undefined} />);
    expect(screen.queryByRole("button", { name: "Excluir" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Nova área" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar em caderno" }));
    const dialog = screen.getByRole("dialog", { name: "Salvar em caderno" });
    fireEvent.change(within(dialog).getByLabelText("Caderno de destino"), { target: { value: "review" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Salvar questões" }));
    expect(saveQuestions).toHaveBeenCalledExactlyOnceWith("review", "public", ["a", "b"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("preserva o destino e a seleção quando o banco retorna erro", async () => {
    saveQuestions.mockImplementation(async () => { throw new Error("Falha temporária"); });
    render(<PublicBulkBar ids={["a", "b", "a"]} onDone={() => {}} adminActions={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar em caderno" }));
    const dialog = screen.getByRole("dialog", { name: "Salvar em caderno" });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Salvar questões" })); });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Falha temporária");
    expect(saveQuestions).toHaveBeenCalledTimes(1);
    expect(saveQuestions.mock.calls[0]).toEqual(["default", "public", ["a", "b"]]);
    expect(within(dialog).getByRole("button", { name: "Salvar questões" })).toBeEnabled();
  });
});
