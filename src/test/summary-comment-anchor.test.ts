import { expect, it } from "vitest";
import {
  anchorFromRange,
  locateSummaryAnchor,
  makeSummaryAnchor,
  rangeForSummaryAnchor,
  summaryAnchorText,
} from "@/lib/summary-comment-anchor";
it("anchors across formatting while ignoring reader-only image controls", () => {
  const root = document.createElement("div");
  root.innerHTML =
    "<p>alfa <b>beta</b></p><button>ampliar</button><p> gama</p>";
  const range = document.createRange();
  range.setStart(root.querySelector("b")!.firstChild!, 0);
  range.setEnd(root.lastElementChild!.firstChild!, 5);
  const anchor = anchorFromRange(root, range)!;
  expect(anchor.quote).toBe("beta gama");
  expect(anchor.start_offset).toBe(5);
  expect(summaryAnchorText(root)).toBe("alfa beta gama");
  expect(rangeForSummaryAnchor(root, anchor)).not.toBeNull();
});
it("relocates a quotation after unrelated insertion and preserves repeated phrases with context", () => {
  const original = "Primeiro trecho. Compare os lados. Último trecho.";
  const start = original.indexOf("Compare");
  const anchor = makeSummaryAnchor(
    original,
    start,
    start + "Compare os lados.".length,
  )!;
  const edited = "Cabeçalho novo. " + original + " Outro: Compare os lados.";
  expect(locateSummaryAnchor(edited, anchor)?.start).toBe(
    edited.indexOf("Compare"),
  );
});
it("refuses ambiguity or deleted text instead of silently linking to the wrong place", () => {
  const anchor = makeSummaryAnchor("Compare", 0, 7)!;
  expect(locateSummaryAnchor("Compare e Compare", anchor)).toBeNull();
  expect(locateSummaryAnchor("Outro texto", anchor)).toBeNull();
  expect(makeSummaryAnchor("   ", 0, 3)).toBeNull();
});
