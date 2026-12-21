import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseDailyChallenge, readDailyQuestion, submitDailyQuestion } from "./daily-question";

const m = vi.hoisted(() => {
  const getSession = vi.fn();
  const rpc = vi.fn();
  const setHeader = vi.fn();
  const abortSignal = vi.fn();
  return { getSession, rpc, setHeader, abortSignal };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: m.getSession }, rpc: m.rpc } }));

const day = {
  day: "2026-12-21", expires_at: "2026-12-22T03:00:00+00:00",
  question: { id: "q1", area: "Medicina", subject: "Anatomia", statement: "Enunciado", options: ["A", "B"] },
  response: null,
};
const session = (owner: string) => ({ data: { session: { user: { id: owner }, access_token: `jwt-${owner}` } }, error: null });
beforeEach(() => {
  Object.values(m).forEach((fn) => fn.mockReset());
  m.getSession.mockResolvedValue(session("a"));
  m.rpc.mockReturnValue({ setHeader: m.setHeader });
  m.setHeader.mockReturnValue({ abortSignal: m.abortSignal });
  m.abortSignal.mockResolvedValue({ data: day, error: null });
});
describe("contrato de Questão do dia", () => {
  it("não aceita gabarito ou seleção incompatível com as alternativas", () => {
    expect(() => parseDailyChallenge({ ...day, response: {
      selected: "C", correct: "A", is_correct: false, explanation: null,
    } })).toThrow();
  });

  it("lê com token fixo da conta do Painel", async () => {
    const signal = new AbortController().signal;
    await expect(readDailyQuestion("a", signal)).resolves.toEqual(day);
    expect(m.rpc).toHaveBeenCalledWith("get_daily_question");
    expect(m.setHeader).toHaveBeenCalledWith("Authorization", "Bearer jwt-a");
    expect(m.abortSignal).toHaveBeenCalledWith(signal);
  });

  it("não envia para uma conta nova nem devolve resultado se o login mudou durante a chamada", async () => {
    m.getSession.mockResolvedValueOnce(session("b"));
    await expect(submitDailyQuestion("a", day, "A")).rejects.toMatchObject({ code: "account_changed" });
    expect(m.rpc).not.toHaveBeenCalled();
    m.getSession.mockResolvedValueOnce(session("a")).mockResolvedValueOnce(session("b"));
    await expect(readDailyQuestion("a", new AbortController().signal)).rejects.toMatchObject({ code: "account_changed" });
  });
});
