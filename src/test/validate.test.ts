import { describe, expect, it } from "vitest";
import { validateQuestion } from "@/lib/validate";

const base = { statement: "Q?", subject: "Cardio", options: [{ letter: "A", text: "x" }, { letter: "B", text: "y" }, { letter: "C", text: "" }], answer: "A" };

describe("validateQuestion", () => {
  it("accepts a valid question", () => expect(validateQuestion(base)).toBeNull());
  it("rejects answer not among filled options", () => expect(validateQuestion({ ...base, answer: "C" })).not.toBeNull());
  it("rejects missing statement", () => expect(validateQuestion({ ...base, statement: " " })).not.toBeNull());
  it("rejects invalid year", () => expect(validateQuestion({ ...base, ano: "20x" })).not.toBeNull());
});

describe("validateQuestion by type", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ letter: String(i + 1), text: "x" }));
  it("V/F needs 4 or 5 statements", () => {
    expect(validateQuestion({ ...base, tipo: "V/F", options: items(3), answer: "VFV" })).not.toBeNull();
    expect(validateQuestion({ ...base, tipo: "V/F", options: items(4), answer: "VFVF" })).toBeNull();
    expect(validateQuestion({ ...base, tipo: "V/F", options: items(6), answer: "VFVFVF" })).not.toBeNull();
  });
  it("V/F needs a V or F on every statement", () => expect(validateQuestion({ ...base, tipo: "V/F", options: items(4), answer: "VF V" })).not.toBeNull());
  it("discursiva needs no options", () => expect(validateQuestion({ ...base, tipo: "Discursivas", options: [], answer: "" })).toBeNull());
});
