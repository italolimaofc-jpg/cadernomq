import { describe, expect, it } from "vitest";
import { visibleQuestionGroups } from "./private-bank-window";

describe("visible private question groups", () => {
  const group = (count: number, offset = 0) => Array.from({ length: count }, (_, i) => i + offset);
  const input = [["A", group(13)], ["B", group(55, 13)], ["C", group(30, 68)]] as const;
  it("mounts only the first 25 cards, while preserving full group membership", () => {
    const { groups, total, visible } = visibleQuestionGroups(input, 25);
    expect(visible).toBe(25);
    expect(total).toBe(98);
    expect(groups[1]?.all).toBe(input[1][1]);
    expect(groups.flatMap((entry) => entry.shown)).toEqual(group(25));
  });
  it("appends batches in order without gaps", () => {
    expect(visibleQuestionGroups(input, 50).groups.flatMap((entry) => entry.shown)).toEqual(group(50));
    expect(visibleQuestionGroups(input, 100).groups.flatMap((entry) => entry.shown)).toEqual(group(98));
    expect(visibleQuestionGroups([], 25).total).toBe(0);
  });
  it("opens a later batch without mounting preceding cards or losing group membership", () => {
    const { groups, total, visible } = visibleQuestionGroups(input, 75, 50);
    expect(groups.flatMap(({ shown }) => shown)).toEqual(group(25, 50));
    expect(groups[0]?.all).toBe(input[1][1]);
    expect({ total, visible }).toEqual({ total: 98, visible: 25 });
  });
});
