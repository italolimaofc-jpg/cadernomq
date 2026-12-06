import { expect, it, vi } from "vitest";
import { fetchDashboardPublicEvents } from "@/lib/use-dashboard-public-events";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

it("pagina por questão, lê somente eventos do usuário e mantém apenas questões do Banco Público", async () => {
  const now = new Date(2026, 10, 1).getTime();
  const rows = Array.from({ length: 200 }, (_, i) => ({
    question_id: String(i + 1), correct: true, answered_at: new Date(now).toISOString(), ms: 1000,
    hist: i === 0 ? [{ at: now - 100, c: false, ms: 500 }, { at: now, c: true, ms: 800 }] : null,
  }));
  const q = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockResolvedValueOnce({ data: rows }).mockResolvedValueOnce({ data: [{ ...rows[1], question_id: "201" }] }),
  };
  let ids: string[] = [];
  const topicReply = () => Promise.resolve({
    data: ids.filter(id => id !== "201").map(id => ({ id, area: "Pediatria", subject: "Crescimento" })),
  });
  const t = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn((_field: string, values: string[]) => { ids = values; return t; }),
    abortSignal: vi.fn(topicReply),
  };
  from.mockImplementation((table) => table === "user_answers" ? q : t);
  const signal = new AbortController().signal;
  const events = await fetchDashboardPublicEvents("owner", signal);
  expect(q.eq).toHaveBeenCalledWith("user_id", "owner");
  expect(q.eq).toHaveBeenCalledWith("bank", "public");
  expect(q.gt).toHaveBeenCalledWith("question_id", "200");
  expect(t.select).toHaveBeenCalledWith("id,area,subject");
  expect(t.in.mock.calls.map(([, batch]) => batch.length)).toEqual([80, 80, 40, 1]);
  expect(t.abortSignal).toHaveBeenCalledWith(signal);
  expect(events).toHaveLength(201);
  expect(events.slice(0, 2).map(e => [e.questionId, e.correct, e.ms])).toEqual([["1", false, 500], ["1", true, 800]]);
});
