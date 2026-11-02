import { describe, expect, it } from "vitest";
import { validateQuestion } from "@/lib/validate";

const base = { statement: "Q?", subject: "Cardio", options: [{ letter: "A", text: "x" }, { letter: "B", text: "y" }, { letter: "C", text: "" }], answer: "A" };

describe("validateQuestion", () => {
  it("accepts a valid question", () => expect(validateQuestion(base)).toBeNull());
  it("rejects answer not among filled options", () => expect(validateQuestion({ ...base, answer: "C" })).not.toBeNull());
  it("rejects missing statement", () => expect(validateQuestion({ ...base, statement: " " })).not.toBeNull());
  it("rejects invalid year", () => expect(validateQuestion({ ...base, ano: "20x" })).not.toBeNull());
});
