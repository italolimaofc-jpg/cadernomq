import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DeepenSheet } from "@/components/DeepenSheet";
import type { Question } from "@/lib/store";

const run = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => run }));
vi.mock("@/lib/deepen.functions", () => ({ deepenChat: vi.fn() }));
vi.mock("@/lib/use-ai-settings", () => ({ useAiSettings: () => ({ canUse: true }) }));
vi.mock("@/components/ByokDialog", () => ({ AiSettings: () => null }));
vi.mock("@/components/RichMessage", () => ({
  RichMessage: ({ text }: { text: string }) => <p>{text}</p>,
}));

it("envia a assinatura anterior e permite reiniciar sem reutilizar contexto inválido", async () => {
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    run
      .mockResolvedValueOnce({ text: "Explicação", signature: "a".repeat(64) })
      .mockRejectedValueOnce(new Error("Histórico inválido. Reinicie a conversa."))
      .mockResolvedValueOnce({ text: "Nova explicação", signature: "b".repeat(64) });
    render(
      <DeepenSheet
        open
        onOpenChange={vi.fn()}
        trigger={{ current: null }}
        q={{ area: "Teste", statement: "Enunciado" } as Question}
      />,
    );
    fireEvent.click(screen.getByText("Explicar esta questão"));
    await screen.findByText("Explicação");
    fireEvent.change(screen.getByLabelText("Pergunta sobre a questão"), {
      target: { value: "Como?" },
    });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Reinicie a conversa");
    expect(run.mock.calls[1]?.[0].data.signature).toEqual("a".repeat(64));
    fireEvent.click(screen.getByText("Reiniciar conversa"));
    fireEvent.click(screen.getByText("Explicar esta questão"));
    await screen.findByText("Nova explicação");
    expect(run.mock.calls[2]?.[0].data.messages).toHaveLength(1);
    expect(run.mock.calls[2]?.[0].data.signature).toBeUndefined();
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});
