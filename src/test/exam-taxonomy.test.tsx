import { render,screen,fireEvent } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import { ModalityPicker } from "@/components/ModalityPicker";
import { modalityLabel,modalityOr,toggleModality,parseExamTaxonomy } from "@/lib/exam-taxonomy";
import { parseQuestionsMeta } from "@/lib/json-import";

it("presents a single searchable modality control with R+ specializations",()=>{
 const changed=vi.fn();
 render(<ModalityPicker selected={[]} onChange={changed} meta={[
  {kind:"modalidade",value:"r_mais",parent:"",n:3},
  {kind:"especialidade_prova",value:"Cardiologia",parent:"r_mais",n:2}
 ]}/>);
 fireEvent.click(screen.getByRole("button",{name:"Modalidade"}));
 expect(screen.getByText("R+ (todas)")).toBeInTheDocument();
 fireEvent.click(screen.getByText("R+ — Cardiologia"));
 expect(changed).toHaveBeenCalledWith(["r_mais:Cardiologia"]);
});
it("keeps R+ parent and child mutually exclusive, preserves unknown, and quotes specialty filters",()=>{
 expect(toggleModality(["r_mais:Cardiologia","revalida"],"r_mais")).toEqual(["revalida","r_mais"]);
 expect(toggleModality(["r_mais","graduacao"],"r_mais:Cirurgia da Mão")).toEqual(["graduacao","r_mais:Cirurgia da Mão"]);
 expect(modalityLabel("nao_identificada")).toBe("Não identificada");
 expect(modalityOr(["nao_identificada","r_mais:Cirurgia da Mão"])).toBe('modalidade.is.null,and(modalidade.eq.r_mais,especialidade_prova.eq."Cirurgia da Mão")');
});
it("validates explicit taxonomy metadata without guessing UFPE modality",()=>{
 expect(parseQuestionsMeta(JSON.stringify([{instituicao:"UFPE",ano:2025}]),true)).toEqual([{instituicao:"UFPE",ano:2025,instituicao_original:"UFPE"}]);
 expect(parseExamTaxonomy({modalidade:"R+",especialidade_prova:"Cardiologia",subtipo_prova:"Ano adicional"},"ENARE")).toMatchObject({modalidade:"r_mais",especialidade_prova:"Cardiologia",subtipo_prova:"ano_adicional",instituicao_original:"ENARE"});
 expect(()=>parseExamTaxonomy({modalidade:"inventado"},"UFPE")).toThrow();
});