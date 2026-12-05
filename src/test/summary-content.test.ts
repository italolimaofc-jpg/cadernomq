import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduleSummarySave, toSummaryHtml } from "../lib/summary-content";

afterEach(() => vi.useRealTimers());
describe("resumos ricos", () => {
  it("preserva Markdown legado, tabelas e imagens sem executá-los como HTML", () => {
    const html = toSummaryHtml("# Cardiologia\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n![Exame](https://example.org/exame.png)");
    expect(html).toContain("<h1>Cardiologia</h1>");
    expect(html).toContain("<table>");
    expect(html).toContain('src="https://example.org/exame.png"');
  });
  it("remove scripts, eventos e URLs perigosas de resumos públicos", () => {
    const html = toSummaryHtml('<p style="background:url(https://evil.test)">Seguro<script>alert(1)</script><img src="https://example.org/a.png" onerror="alert(1)"><a href="javascript:alert(1)">link</a></p>');
    expect(html).toContain("Seguro");
    expect(html).not.toMatch(/script|onerror|javascript:|background:/);
  });
  it("preserva alinhamento e converte tarefas antigas para o editor", () => {
    expect(toSummaryHtml('<p style="text-align: center">Texto</p>')).toContain('style="text-align: center"');
    const html = toSummaryHtml("- [x] Revisado\n- [ ] Pendente");
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');
  });
  it("salva somente após 1500ms sem digitação", () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const cancel = scheduleSummarySave(save);
    vi.advanceTimersByTime(1000);
    cancel();
    scheduleSummarySave(save);
    vi.advanceTimersByTime(1499);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
