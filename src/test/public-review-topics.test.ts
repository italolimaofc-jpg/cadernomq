import { expect, it, vi } from "vitest";
import { fetchPublicReviewTopics } from "@/lib/public-review";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));

it("lê as respostas do próprio usuário em lotes e só busca a classificação de pendências", async () => {
  const answered = Array.from({ length: 200 }, (_, i) => ({ question_id: String(i + 1), correct: true, streak: null as number | null, streak_at: null as number | null }));
  answered[0] = { question_id: "1", correct: false, streak: null, streak_at: null };
  answered[1] = { question_id: "2", correct: true, streak: 1, streak_at: 123 };
  answered[2] = { question_id: "3", correct: true, streak: 3, streak_at: 456 };
  const last = [{ question_id: "201", correct: false, streak: 0, streak_at: 789 }];
  const next = vi.fn().mockResolvedValueOnce({ data: answered }).mockResolvedValueOnce({ data: last });
  const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(), abortSignal: next };
  let selected: string[] = [];
  const t = {
    select: vi.fn().mockReturnThis(),
    in: vi.fn((_column: string, ids: string[]) => { selected = ids; return t; }),
    abortSignal: vi.fn(() => Promise.resolve({ data: selected.map((id) => ({ id, area: "Pediatria", subject: "Crescimento" })) })),
  };
  from.mockImplementation((table) => table === "user_answers" ? q : t);
  const signal = new AbortController().signal;
  const result = await fetchPublicReviewTopics("own-user", 3, signal);
  expect(q.eq).toHaveBeenCalledWith("user_id", "own-user");
  expect(q.eq).toHaveBeenCalledWith("bank", "public");
  expect(q.gt).toHaveBeenCalledWith("question_id", "200");
  expect(t.select).toHaveBeenCalledWith("id,area,subject");
  expect(t.in.mock.calls.map(([, ids]) => ids)).toEqual([["1", "2"], ["201"]]);
  expect(t.abortSignal).toHaveBeenCalledWith(signal);
  expect(result.map(({ id }) => id)).toEqual(["1", "2", "201"]);
  expect(result.map(({ cooldownStart }) => cooldownStart)).toEqual([undefined, 123, undefined]);
});
