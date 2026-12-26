import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRef, useState } from "react";
import { QuestionActionMenu } from "@/components/QuestionActionMenu";

const mocks = vi.hoisted(() => ({ share: vi.fn(), sendReport: vi.fn() }));
vi.mock("@/components/ShareToGroupButton", () => ({
  useShareToGroup: () => ({ open: null, start: mocks.share, close: vi.fn() }),
  ShareDialog: () => null,
}));
vi.mock("@/lib/reports", () => ({ REPORT_CATS: ["Gabarito"], sendReport: mocks.sendReport }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
function Harness({ admin = false, tools = true }: { admin?: boolean; tools?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [marked, setMarked] = useState(false);
  return <QuestionActionMenu
    questionId="public-1" statement="Enunciado" trigger={ref}
    allowTools={tools} reportable
    onFlashcard={() => mocks.sendReport("flashcard")} onDeepen={() => mocks.sendReport("deepen")}
    {...(admin && {
      onEdit: () => mocks.sendReport("edit"),
      redo: { scope: "Limpar progresso.", run: async () => mocks.sendReport("redo") },
      remove: { scope: "Excluir para todos.", run: async () => mocks.sendReport("delete") },
      attention: { required: marked, set: async (required: boolean) => { setMarked(required); mocks.sendReport("attention", required); } },
    })}
  />;
}
async function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações da questão" }), { key: "Enter" });
  return screen.findByRole("menu");
}
it("reúne as ferramentas de estudo sem revelar ações administrativas", async () => {
  render(<Harness />);
  expect(screen.queryByText("Gerar flashcard")).not.toBeInTheDocument();
  const menu = await openMenu();
  for (const name of ["Gerar flashcard", "Aprofundar", "Reportar erro", "Compartilhar no grupo"]) {
    expect(within(menu).getByRole("menuitem", { name })).toBeVisible();
  }
  expect(within(menu).queryByRole("menuitem", { name: "Sinalizar atenção" })).not.toBeInTheDocument();
  expect(within(menu).queryByRole("menuitem", { name: "Excluir questão" })).not.toBeInTheDocument();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Compartilhar no grupo" }));
  expect(mocks.share).toHaveBeenCalledOnce();
});
it("mantém ações de edição, confirmação de exclusão e alternância de atenção", async () => {
  render(<Harness admin />);
  let menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Sinalizar atenção" }));
  await waitFor(() => expect(mocks.sendReport).toHaveBeenCalledWith("attention", true));
  menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Retirar sinalização" }));
  await waitFor(() => expect(mocks.sendReport).toHaveBeenCalledWith("attention", false));
  menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Excluir questão" }));
  const confirm = await screen.findByRole("alertdialog");
  expect(mocks.sendReport).not.toHaveBeenCalledWith("delete");
  fireEvent.click(within(confirm).getByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(mocks.sendReport).toHaveBeenCalledWith("delete"));
});
it("preserva confirmação de refazer, modal de relato e retorno de foco", async () => {
  render(<Harness admin />);
  let menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Refazer questão" }));
  const confirm = await screen.findByRole("alertdialog");
  fireEvent.click(within(confirm).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(mocks.sendReport).not.toHaveBeenCalledWith("redo");
  menu = await openMenu();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Reportar erro" }));
  const report = await screen.findByRole("dialog", { name: "Reportar erro na questão" });
  fireEvent.click(within(report).getByRole("button", { name: "Gabarito" }));
  fireEvent.click(within(report).getByRole("button", { name: "Enviar relato" }));
  await waitFor(() => expect(mocks.sendReport).toHaveBeenCalledWith("public-1", "Gabarito", ""));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
it("não oferece ferramentas em contexto restrito sem ações disponíveis", () => {
  render(<Harness tools={false} />);
  expect(screen.queryByRole("button", { name: "Mais ações da questão" })).not.toBeInTheDocument();
});
