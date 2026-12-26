import { render,screen,fireEvent,waitFor,cleanup } from "@testing-library/react";
import { QueryClient,QueryClientProvider } from "@tanstack/react-query";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import ExamIncidencePanel from "@/components/ExamIncidencePanel";
import { addPlannedExam,readChecklist,addTopicToChecklist } from "@/lib/exam-checklists";
import { incidenceBankFilters,emptyIncidenceScope } from "@/lib/public-incidence";
const f=vi.hoisted(()=>({calls:[] as [string,unknown][],refetch:vi.fn(),success:vi.fn()}));
vi.mock("@/lib/public-bank",()=>({usePublicQuestionMeta:()=>({data:[{kind:"area",value:"Clínica",parent:"",n:3},{kind:"institution",value:"SES-PE",parent:"",n:3}],isPending:false,isError:false,refetch:f.refetch})}));
vi.mock("sonner",()=>({toast:{success:f.success,info:vi.fn(),error:vi.fn()}}));
vi.mock("@tanstack/react-router",()=>({Link:({children,search}:{children:React.ReactNode;search:unknown})=><a href="#" data-search={JSON.stringify(search)}>{children}</a>}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(name:string,args:unknown)=>{f.calls.push([name,args]);return {abortSignal:async()=>{
 if(name==="public_catalog_version")return {data:{geracao:"g",revisao:"1"},error:null};
 if(name==="public_incidence_options")return {data:{generation:"g",revision:"1",years:[2024],modalities:["acesso_direto"],origins:["SES-PE 2024.I Grupo 01"]},error:null};
 if(name==="public_incidence_rank")return {data:{generation:"g",revision:"1",total:3,tagged:2,classified:3,subjects:2,rows:[{area:"Clínica",subject:"Asma",total:2,topTag:"Terapia",tagTotal:2,ties:1},{area:"Clínica",subject:"Sono",total:1,topTag:null,tagTotal:null,ties:0}]},error:null};
 return {data:{generation:"g",revision:"1",total:2,tagCount:1,tags:[{tag:"Terapia",key:"terapia",total:2}]},error:null};
 }}}}}));
let qc:QueryClient;
beforeEach(()=>{localStorage.clear();f.calls=[];f.success.mockClear();qc=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});});
afterEach(()=>{cleanup();qc.clear();});
const setup=()=>render(<QueryClientProvider client={qc}><ExamIncidencePanel owner="fixture"/></QueryClientProvider>);
it("mostra ranking, detalhes e acesso à questão com tag e escopo exato",async()=>{
 setup();expect(await screen.findByText("Assuntos mais cobrados")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Prova específica"}));expect(screen.getByText(/Selecione a instituição/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Instituição"),{target:{value:"SES-PE"}});await waitFor(()=>expect(screen.getByLabelText("Ano")).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText("Ano"),{target:{value:"2024"}});await waitFor(()=>expect(screen.getByLabelText("Modalidade")).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText("Modalidade"),{target:{value:"acesso_direto"}});await waitFor(()=>expect(screen.getByLabelText("Caderno / edição")).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText("Caderno / edição"),{target:{value:"SES-PE 2024.I Grupo 01"}});
 await waitFor(()=>expect(f.calls.some(([n,a])=>n==="public_incidence_rank"&&JSON.stringify(a).includes("SES-PE 2024.I Grupo 01"))).toBe(true));
 fireEvent.click(await screen.findByRole("button",{name:/Terapia 2 · 100%/}));const link=await screen.findByRole("link",{name:/Ver questões da tag/});
 expect(JSON.parse(link.getAttribute("data-search")!)).toMatchObject({area:["Clínica"],subject:["Asma"],banca:["SES-PE"],ano:["2024"],modalidade:["acesso_direto"],origem:"SES-PE 2024.I Grupo 01",tags:["Terapia"]});
});
it("adiciona assunto ao checklist correto e não duplica ou acessa outro perfil",async()=>{
 const id=addPlannedExam("fixture","Prova de Clínica","2027-02-01");const other=addPlannedExam("other","Outra prova","2027-02-02");setup();
 fireEvent.click(await screen.findByRole("button",{name:"Checklist"}));expect(readChecklist(localStorage,"fixture",id)).toHaveLength(1);expect(readChecklist(localStorage,"fixture",id)[0]?.text).toBe("Asma");
 expect(addTopicToChecklist("fixture",id,"asma")).toBe(false);expect(()=>addTopicToChecklist("fixture",other,"Sono")).toThrow();expect(f.success).toHaveBeenCalled();
});
it("preserva a seleção de tag sem exigir modalidade e sem expor o banco completo ao navegador",()=>{
 expect(incidenceBankFilters({...emptyIncidenceScope,area:"Clínica"},{area:"Clínica",subject:"Asma"},"Terapia")).toMatchObject({area:["Clínica"],subject:["Asma"],tags:["Terapia"],banca:[]});
});