import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { StudyIconEditButton, StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import { studyIconStorageKey, studyIconTargetKey, type StudyIconTarget } from "@/lib/study-icons";

vi.mock("@/lib/platform", () => ({ isNativeShell: false }));

function Harness({target, owner="test-owner"}: {target:StudyIconTarget; owner?:string}) {
  const [open,setOpen] = useState(false);
  const icons=useStudyIcons(owner);
  return <>
    <StudyIconEditButton icon={icons.resolve(target)} label="Alterar ícone" onEdit={() => setOpen(true)} />
    {open && <StudyIconPicker target={target} current={icons.resolve(target)} onSave={id => icons.update(target,id)} onClose={() => setOpen(false)} />}
  </>;
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("seletor ampliado", () => {
  it.each<StudyIconTarget>([
    {area:"Cardiologia",subject:"Arritmias"},
    {kitId:"kit-1",title:"Cardiologia"},
    {deckId:"deck-1",title:"Cardiologia"},
    {notebookId:"notebook-1",title:"Cardiologia"},
  ])("escolhe, salva, mantém após reabertura e restaura um novo ícone", target => {
    const r=render(<Harness target={target}/>);
    const open=()=>fireEvent.click(screen.getByRole("button",{name:"Alterar ícone"}));
    open();
    const picker=screen.getByRole("dialog");
    expect(within(picker).getAllByRole("button").filter(b => b.hasAttribute("aria-pressed"))).toHaveLength(171);
    const query=within(picker).getByRole("searchbox",{name:"Buscar ícone"});
    fireEvent.change(query,{target:{value:"ambulancia"}});
    const item=within(picker).getByRole("button",{name:"Ambulância"});
    expect(within(picker).queryByRole("button",{name:"Hospital"})).toBeNull();
    fireEvent.click(item);
    expect(item.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(picker).getByRole("button",{name:"Salvar ícone"}));
    expect(JSON.parse(localStorage.getItem(studyIconStorageKey("test-owner"))!)[studyIconTargetKey(target)]).toBe("ambulance");
    expect(screen.getByRole("button",{name:"Alterar ícone"}).querySelector('[data-study-icon="ambulance"]')).not.toBeNull();
    r.unmount();
    render(<Harness target={target}/>);
    expect(screen.getByRole("button",{name:"Alterar ícone"}).querySelector('[data-study-icon="ambulance"]')).not.toBeNull();
    open();
    fireEvent.click(screen.getByRole("button",{name:"Restaurar padrão"}));
    fireEvent.click(screen.getByRole("button",{name:"Salvar ícone"}));
    expect(JSON.parse(localStorage.getItem(studyIconStorageKey("test-owner"))!)).not.toHaveProperty(studyIconTargetKey(target));
  });
  it("distingue busca sem resultados e permite apagar filtro sem mudar seleção", () => {
    render(<Harness target={{kitId:"kit-1",title:"Estudo"}}/>);
    fireEvent.click(screen.getByRole("button",{name:"Alterar ícone"}));
    const input=screen.getByRole("searchbox");
    fireEvent.change(input,{target:{value:"inexistente e impossível"}});
    expect(screen.getByText("Nenhum ícone encontrado.")).toBeTruthy();
    fireEvent.change(input,{target:{value:""}});
    expect(screen.getByRole("button",{name:"Hospital"})).toBeTruthy();
  });
});

describe("gravuras anatômicas", () => {
  it.each<StudyIconTarget>([
    {area:"Cardiologia",subject:"Arritmias"},
    {kitId:"kit-anatomy",title:"Cardiologia"},
    {deckId:"deck-anatomy",title:"Cardiologia"},
    {notebookId:"book-anatomy",title:"Cardiologia"},
  ])("busca, aplica, restaura e reabre uma gravura sem alterar os ícones antigos", target => {
    const r=render(<Harness target={target}/>);
    fireEvent.click(screen.getByRole("button",{name:"Alterar ícone"}));
    const picker=screen.getByRole("dialog");
    expect(within(picker).getByRole("group",{name:"Órgãos e estruturas anatômicas"})).toBeTruthy();
    fireEvent.change(within(picker).getByRole("searchbox"),{target:{value:"pulmoes"}});
    const organ=within(picker).getByRole("button",{name:"Pulmões"});
    expect(organ.querySelector("img")?.getAttribute("src")).toBe("/study-icons/anatomy/lungs.webp");
    fireEvent.click(organ);
    fireEvent.click(within(picker).getByRole("button",{name:"Salvar ícone"}));
    expect(JSON.parse(localStorage.getItem(studyIconStorageKey("test-owner"))!)[studyIconTargetKey(target)]).toBe("lungs");
    r.unmount(); render(<Harness target={target}/>);
    expect(screen.getByRole("button",{name:"Alterar ícone"}).querySelector("img")?.getAttribute("src")).toBe("/study-icons/anatomy/lungs.webp");
    fireEvent.click(screen.getByRole("button",{name:"Alterar ícone"}));
    fireEvent.click(screen.getByRole("button",{name:"Restaurar padrão"}));
    fireEvent.click(screen.getByRole("button",{name:"Salvar ícone"}));
    expect(JSON.parse(localStorage.getItem(studyIconStorageKey("test-owner"))!)).not.toHaveProperty(studyIconTargetKey(target));
  });
});
it("busca a mama e mantém os 23 laços em categoria separada, salvando a cor selecionada",()=>{
  const target={area:"Mastologia"};
  render(<Harness target={target}/>);
  fireEvent.click(screen.getByRole("button",{name:"Alterar ícone"}));
  const picker=screen.getByRole("dialog");
  expect(within(within(picker).getByRole("group",{name:"Laços de conscientização"})).getAllByRole("button")).toHaveLength(23);
  const input=within(picker).getByRole("searchbox");
  fireEvent.change(input,{target:{value:"mama"}});
  expect(within(picker).getByRole("button",{name:"Mama (glândula mamária)"}).querySelector("img")?.getAttribute("src")).toBe("/study-icons/anatomy/breast_anatomical.webp");
  fireEvent.change(input,{target:{value:"laco amarelo"}});
  const ribbon=within(picker).getByRole("button",{name:"Laço amarelo"});
  expect(ribbon.querySelector("img")?.getAttribute("src")).toBe("/study-icons/campaigns/ribbon_yellow.webp");
  fireEvent.click(ribbon);
  fireEvent.click(within(picker).getByRole("button",{name:"Salvar ícone"}));
  expect(JSON.parse(localStorage.getItem(studyIconStorageKey("test-owner"))!)[studyIconTargetKey(target)]).toBe("ribbon_yellow");
});