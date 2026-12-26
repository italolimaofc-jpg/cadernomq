import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { PainelHome } from "@/components/PainelHome";
import ExamChecklists from "@/components/ExamChecklists";
import { addPlannedExam, addTopicToChecklist } from "@/lib/exam-checklists";

vi.mock("@/lib/platform",()=>({isNativeShell:false}));
vi.mock("@/lib/account",()=>({useAccountProfile:()=>({data:"Estudante"})}));
vi.mock("@/lib/public-bank",()=>({usePublicStats:()=>({data:{activity:[]}})}));
vi.mock("@/lib/flashcards",()=>({useFlashcards:()=>({overview:[]})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:()=>({select:()=>({gte:()=>({limit:async()=>({data:[]})})})})}}));
beforeEach(()=>localStorage.clear());
afterEach(cleanup);

it("mantém calendário e checklist no mesmo grid, com calendário primeiro e checklist funcional",async()=>{
 const id=addPlannedExam("fixture","P1 de Pediatria","2027-01-15");
 addTopicToChecklist("fixture",id,"Asma");
 render(<PainelHome questions={[]} attempts={{}} owner="fixture" calendarAside={<section aria-label="Checklist de provas"><ExamChecklists owner="fixture"/></section>}/>);
 const calendar=screen.getByRole("button",{name:/Próxima prova/}).parentElement!;
 const checklist=screen.getByRole("region",{name:"Checklist de provas"});
 expect(calendar.nextElementSibling).toBe(checklist);
 expect(calendar.parentElement).toHaveClass("lg:grid-cols-2");
 expect(await screen.findByRole("checkbox",{name:"Asma"})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Mês anterior"}));
 fireEvent.click(screen.getByRole("checkbox",{name:"Asma"}));
 expect(screen.getByText("1 de 1 assuntos estudados")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:/Próxima prova/}));
 expect(screen.queryByRole("button",{name:"Mês anterior"})).toBeNull();
 expect(screen.getByRole("checkbox",{name:"Asma"})).toBeVisible();
});
