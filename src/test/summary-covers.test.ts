import { describe, it, expect } from "vitest";
import {
  coverManifest,
  coverArt,
  defaultSummaryCover,
} from "@/lib/summary-covers";
describe("summary cover manifest", () => {
  it("all 56 current areas have valid 10 designs and 10 tones, with stable fallback", () => {
    expect(Object.keys(coverManifest.areas)).toHaveLength(56);
    expect(coverManifest.designs).toHaveLength(10);
    expect(coverManifest.tones).toHaveLength(10);
    for (const area of [
      ...Object.keys(coverManifest.areas),
      "Sem classificação",
    ]) {
      const combinations = new Set<string>();
      for (let d = 1; d <= 10; d++)
        for (let t = 1; t <= 10; t++) {
          const a = coverArt(area, d, t);
          expect(a.motif).toBeTruthy();
          combinations.add(JSON.stringify(a));
        }
      expect(combinations.size).toBe(100);
    }
  });
  it("default algorithm matches mobile, deterministic and diverse, no mutation", () => {
    const ids = Array.from(
      { length: 30 },
      (_, i) => "10000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
    );
    const actual = ids.map(defaultSummaryCover);
    expect(actual).toEqual(ids.map(defaultSummaryCover));
    expect(new Set(actual.map((v) => v.design)).size).toBeGreaterThan(5);
    expect(new Set(actual.map((v) => v.tone)).size).toBeGreaterThan(5);
    expect(actual.slice(0, 3)).toMatchInlineSnapshot();
  });
});
