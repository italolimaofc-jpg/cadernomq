import { describe, it, expect } from "vitest";
import { buildSimulado } from "@/lib/simulado";
import type { Question } from "@/lib/store";

const q = (id: string, area: string, subject: string) => ({ id, area, subject, source: "", statement: id, options: [], answer: null, explanation: null, images: [] }) as unknown as Question;
const bank = [q("1", "Cardiologia", "HAS"), q("2", "Cardiologia", "IC"), q("3", "Pediatria", "Febre"), q("4", "Pediatria", "Asma")];

describe("buildSimulado", () => {
  it("uses only questions from the chosen areas", () => {
    expect(buildSimulado(bank, ["Pediatria"], [], 10).map((x) => x.id).sort()).toEqual(["3", "4"]);
  });
  it("matches any chosen subject", () => {
    expect(buildSimulado(bank, [], ["HAS", "Asma"], 10).map((x) => x.id).sort()).toEqual(["1", "4"]);
  });
  it("respects the requested count", () => {
    expect(buildSimulado(bank, [], [], 2)).toHaveLength(2);
  });
});
