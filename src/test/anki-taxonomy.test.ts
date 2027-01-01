
// @vitest-environment node
import {expect,it} from "vitest";
import type {TaxonomyV2} from "@/lib/canonical-taxonomy";
import {makeAnkiTaxonomyClassifier,classifyAnkiDeck} from "@/lib/anki-taxonomy";
const areas=[
  {id:"ped",nome:"Pediatria"},{id:"pneu",nome:"Pneumologia"},{id:"obs",nome:"Obstetrícia"},
  {id:"gin",nome:"Ginecologia"},{id:"neo",nome:"Neonatologia"},{id:"cir",nome:"Cirurgia Oncológica"},
  {id:"prev",nome:"Medicina Preventiva"},
].map(a=>({...a,slug:a.id,grupo_navegacao:"x"}));
const assuntos=[
  {id:"a1",area_id:"ped",nome:"Asma na infância e adolescência"},
  {id:"a2",area_id:"ped",nome:"Bronquiolite viral aguda"},
  {id:"a3",area_id:"ped",nome:"Infecções respiratórias na infância"},
  {id:"a4",area_id:"pneu",nome:"Asma"},
  {id:"a5",area_id:"obs",nome:"Ultrassonografia em obstetrícia"},
  {id:"a6",area_id:"gin",nome:"Endometriose e adenomiose"},
  {id:"a7",area_id:"neo",nome:"Reanimação Neonatal"},
  {id:"a8",area_id:"neo",nome:"Icterícia"},
  {id:"a9",area_id:"neo",nome:"Sepse neonatal"},
  {id:"a10",area_id:"cir",nome:"Princípios de cirurgia oncológica"},
  {id:"a11",area_id:"prev",nome:"Gestão, financiamento e organização do SUS"},
].map(s=>({...s,slug:s.id}));
const taxonomy:TaxonomyV2={version:2,manifestHash:"a".repeat(64),revision:1,areas,assuntos,aliases:[{area_anterior:"Obstetrícia",assunto_anterior:"Obstetrícia",assunto_id:"a5"}],legados:[],destinos:[],facetas:assuntos.map(s=>({area:areas.find(a=>a.id===s.area_id)!.nome,assunto:s.nome,quantidade:1,canonico:true}))};
const c=makeAnkiTaxonomyClassifier(taxonomy);
it("uses specialty scope and canonical topics; preserves accents and names",()=>{
  expect(c.deck("Medicina::Pediatria::Pediatria - Asma").link).toEqual({area:"Pediatria",subject:"Asma na infância e adolescência"});
  expect(c.deck("Medicina::Pneumologia::Asma").link).toEqual({area:"Pneumologia",subject:"Asma"});
  expect(c.deck("Medicina::Preventiva::Financiamento do SUS").link).toEqual({area:"Medicina Preventiva",subject:"Gestão, financiamento e organização do SUS"});
  expect(c.deck("Medicina::Pediatria::Pneumonia").link).toEqual({area:"Pediatria",subject:"Infecções respiratórias na infância"});
});
it("avoids incorrectly assigning a broad/mixed folder to a specific topic",()=>{
  expect(c.deck("Medicina::Ginecologia e Obstetrícia+").kind).toBe("unlinked");
  expect(c.deck("Medicina::Ginecologia e Obstetrícia::Multimídia::Ultrassonografia Mamária").kind).toBe("unlinked");
  expect(c.deck("Medicina::Obstetrícia").link).toEqual({area:"Obstetrícia",subject:"Sem assunto"});
  expect(c.deck("Medicina::Princípios de Cirurgia::Fios e Suturas").kind).toBe("unlinked");
  expect(c.deck("Medicina::Tema inexistente").kind).toBe("unlinked");
});
it("handles neonatal subtopics and ambiguous compound topics",()=>{
  expect(c.deck("Medicina::Pediatria::Reanimação Neonatal").link).toEqual({area:"Neonatologia",subject:"Reanimação Neonatal"});
  expect(c.deck("Medicina::Pediatria::Icterícia e sepse neonatal").link.subject).toBe("Sem assunto");
});
it("uses meaningful tags to refine a broad deck without replacing conflicting topics",()=>{
  expect(c.card("Medicina::Pediatria::Flashcards",["Asma","https://example.invalid/foo"]).link.subject).toBe("Asma na infância e adolescência");
  expect(c.card("Medicina::Pediatria::Asma",["Bronquiolite"]).link.subject).toBe("Sem assunto");
  expect(c.card("Medicina::Pediatria::Asma",["Pneumologia::Asma"]).kind).toBe("unlinked");
  expect(c.card("Medicina::Pediatria::Flashcards",["Asma","Bronquiolite"]).link.subject).toBe("Sem assunto");
});
it("never maps an inactive or missing canonical pair",()=>{
  const changed={...taxonomy,facetas:taxonomy.facetas.map(f=>f.assunto==="Asma na infância e adolescência"?{...f,quantidade:0}:f)};
  const next=makeAnkiTaxonomyClassifier(changed);
  expect(next.manifestHash).not.toBe(c.manifestHash);
  expect(next.deck("Medicina::Pediatria::Asma").link.subject).toBe("Sem assunto");
});
it("preserves source details, changes only the imported canonical link",()=>{
  const original={deck:"Medicina::Pediatria::Asma",images:[],duplicates:0,cards:[{front:"Pergunta",back:"Resposta",area:"Geral",subject:"Geral",tags:["tag"],difficulty:null}]};
  const next=classifyAnkiDeck(original,c);
  expect(next.cards[0]).toEqual({...original.cards[0],area:"Pediatria",subject:"Asma na infância e adolescência"});
  expect(original.cards[0]?.area).toBe("Geral");
});

it("honors explicit organized canonical paths and private Geral without inventing public topics",()=>{
  const path="Caderno organizado v1::Pediatria::Asma na infância e adolescência::Curso fonte 42::Asma";
  expect(c.deck(path).link).toEqual({area:"Pediatria",subject:"Asma na infância e adolescência"});
  expect(c.card(path,["Pneumologia::Asma","Bronquiolite"]).link).toEqual(c.deck(path).link);
  expect(c.card("Caderno organizado v1::Pediatria::Geral::Temas diversos",["Asma"]).link).toEqual({area:"Pediatria",subject:"Geral"});
  expect(c.deck("Caderno organizado v1::Geral::Geral::Tema incerto").link).toEqual({area:"Geral",subject:"Geral"});
  expect(c.deck("Caderno organizado v1::Pediatria::Assunto inventado::Asma").link).toEqual({area:"Sem vínculo",subject:"Sem vínculo"});
  expect(c.deck("Caderno organizado v1::Área inventada::Geral::Asma").link).toEqual({area:"Sem vínculo",subject:"Sem vínculo"});
});