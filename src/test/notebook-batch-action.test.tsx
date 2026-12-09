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
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("permite a conta comum salvar a seleção sem controles de administração", async () => {
    saveQuestions.mockResolvedValue(undefined);
    render(<PublicBulkBar ids={["a", "b"]} onDone={() => {}} adminActions={undefined} />);
    expect(screen.queryByRole("button", { name: "Editar em lote" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Excluir do banco" })).not.toBeInTheDocument();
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

  it("agrupa a edição atrás de um botão e atualiza só os campos preenchidos", async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn();
    render(<PublicBulkBar ids={["a", "b"]} onDone={vi.fn()} adminActions={{ update, remove }} />);
    expect(screen.getByText("2 questões selecionadas")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Editar em lote" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Nova área")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const form = screen.getByRole("form", { name: "Editar dados das questões" });
    const apply = within(form).getByRole("button", { name: "Aplicar alterações" });
    expect(apply).toBeDisabled();
    fireEvent.change(within(form).getByLabelText("Nova área"), { target: { value: " Pediatria " } });
    fireEvent.change(within(form).getByLabelText("Ano"), { target: { value: "2025" } });
    await act(async () => { fireEvent.click(apply); });
    expect(update).toHaveBeenCalledExactlyOnceWith(["a", "b"], { area: "Pediatria", ano: 2025 });
    expect(within(form).getByLabelText("Nova área")).toHaveValue("");
    expect(remove).not.toHaveBeenCalled();
  });

  it("preserva os campos após erro e só exclui após confirmação", async () => {
    const update = vi.fn().mockRejectedValue(new Error("Erro temporário"));
    const remove = vi.fn().mockRejectedValueOnce(new Error("Erro temporário")).mockResolvedValueOnce(undefined);
    const onDone = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    render(<PublicBulkBar ids={["a"]} onDone={onDone} adminActions={{ update, remove }} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar em lote" }));
    const field = screen.getByLabelText("Novo assunto");
    fireEvent.change(field, { target: { value: "Asma" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aplicar alterações" })); });
    expect(field).toHaveValue("Asma");
    fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" }));
    expect(confirm).toHaveBeenCalledWith("Excluir a questão selecionada do Banco Público?");
    expect(remove).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" })); });
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Excluir do banco" })); });
    expect(remove).toHaveBeenLastCalledWith(["a"]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
