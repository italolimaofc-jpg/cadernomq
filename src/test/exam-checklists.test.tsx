// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ExamChecklists from "../components/ExamChecklists";
import { PANEL_PLAN_KEY, addChecklistTopics, addPlannedExam, readPanelPlan } from "../lib/exam-checklists";

beforeEach(() => localStorage.clear());
afterEach(cleanup);
describe("Painel: checklist de prova", () => {
  it("reusa provas existentes, aceita uma lista colada e mantém o progresso após reabrir", async () => {
    localStorage.setItem(PANEL_PLAN_KEY, JSON.stringify({ exams: [{ id: "old", name: "P1 de Pediatria", date: "2027-01-15" }] }));
    const ui = render(<ExamChecklists owner="a" />);
    expect(await screen.findByText("P1 de Pediatria · 15/01/2027")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Assuntos da prova"), { target: { value: "- Asma\n2. Imunização\nasma" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar assuntos" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Asma" }));
    expect(screen.getByText("1 de 2 assuntos estudados")).toBeTruthy();
    ui.unmount();
    render(<ExamChecklists owner="a" />);
    expect((await screen.findByRole("checkbox", { name: "Asma" }) as HTMLInputElement).checked).toBe(true);
  });
  it("cadastra a prova no calendário e não mostra a prova nova a outra conta", async () => {
    const ui = render(<ExamChecklists owner="a" />);
    fireEvent.change(await screen.findByLabelText("Nome da prova"), { target: { value: "P1 de Ginecologia" } });
    fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2027-02-25" } });
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar prova" }));
    await waitFor(() => expect(readPanelPlan(localStorage).exams[0]).toMatchObject({ name: "P1 de Ginecologia", owner: "a" }));
    ui.unmount();
    render(<ExamChecklists owner="b" />);
    expect(await screen.findByLabelText("Nome da prova")).toBeTruthy();
    expect(screen.queryByText(/P1 de Ginecologia/)).toBeNull();
  });
  it("mantém o calendário legado e rejeita duplicatas da mesma conta", () => {
    localStorage.setItem(PANEL_PLAN_KEY, JSON.stringify({ exam: "2027-02-01", target: "P1", q: 50 }));
    expect(readPanelPlan(localStorage)).toMatchObject({ q: 50, exams: [{ id: "e0", name: "P1" }] });
    expect(() => addPlannedExam("a", " p1 ", "2027-02-01")).toThrow(/Já existe/);
    expect(addChecklistTopics([], "• Cardiologia\n\n- Cardiologia", () => "1")).toEqual([{ id: "1", text: "Cardiologia", done: false }]);
  });
});
