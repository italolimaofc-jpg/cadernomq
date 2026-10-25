import { describe, it, expect } from "vitest";
import { buildStats } from "@/routes/painel";
import type { Question } from "@/lib/store";

const q = (id: string, subject: string) =>
  ({ id, area: subject, subject, statement: "", options: [], answer: "A", explanation: null, source: "x.pdf", images: [] }) as Question;

describe("painel por assunto", () => {
  it("conta acertos e erros por assunto", () => {
    const rows = buildStats([q("1", "Cardio"), q("2", "Cardio"), q("3", "Pedi")], {
      "1": { selected: "A", correct: true, at: 0, ms: 60_000 },
      "2": { selected: "B", correct: false, at: 0, ms: 30_000 },
    }, (x) => [x.subject]);
    expect(rows.find((r) => r.name === "Cardio")).toEqual({ name: "Cardio", total: 2, right: 1, wrong: 1, ms: 90_000 });
    expect(rows.find((r) => r.name === "Pedi")).toEqual({ name: "Pedi", total: 1, right: 0, wrong: 0, ms: 0 });
  });
});
