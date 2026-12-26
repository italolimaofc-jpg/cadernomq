import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PortalIA } from "@/routes/colaborar-ia";
import { ColaboracaoIA } from "@/routes/colaboracao-ia";
import { parseSubmission } from "@/lib/ai-collaboration";
const f=vi.hoisted(()=>({rpc:vi.fn(),download:vi.fn(),admin:false,logged:true,db:vi.fn()}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=>()=>({})}));
vi.mock("@/lib/account",()=>({useAdminRole:()=>({data:f.admin,isPending:false,isError:false})}));
vi.mock("@/lib/store",()=>({useSession:()=>({session:f.logged?{user:{id:"admin"}}:null,accountVersion:1})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:f.db}}));
vi.mock("@/lib/ai-collaboration",async original=>({...await original<typeof import("@/lib/ai-collaboration")>(),portalRpc:f.rpc,downloadJson:f.download}));
const token="a".repeat(64),id="11111111-1111-1111-1111-111111111111";
const question={id,area:"Cardiologia",assunto:"Asma",enunciado:"Questão de teste",alternativas:[{letter:"A",text:"sim"}],resposta:"A"};
const sample={label:"IA piloto",area:"Cardiologia",expires_at:new Date(Date.now()+3600000).toISOString(),questions:[question]};
beforeEach(()=>{f.rpc.mockReset();f.download.mockReset();f.db.mockReset();f.admin=false;f.logged=true;window.history.replaceState(null,"","/colaborar-ia");});
afterEach(cleanup);
it("não expõe a área administrativa a não administradores nem consulta a API",()=>{
 render(<ColaboracaoIA/>);expect(screen.getByRole("alert")).toHaveTextContent("Acesso restrito");expect(f.db).not.toHaveBeenCalled();
});
it("abre o lote pelo fragmento, retira o token da URL e envia JSON sem conta",async()=>{
 f.logged=false;f.rpc.mockImplementation(async(name:string)=>name==="ai_collab_read"?sample:{applied:1,already_applied:0});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 expect(await screen.findByText("IA piloto")).toBeInTheDocument();expect(window.location.hash).toBe("");expect(f.rpc).toHaveBeenCalledWith("ai_collab_read",token,undefined,expect.anything());
 fireEvent.click(screen.getByText("Baixar questões JSON"));expect(f.download).toHaveBeenCalledWith("questoes-caderno-ia.json",[question]);
 fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify([{id,explicacao:"comentário válido"}])}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));
 await waitFor(()=>expect(f.rpc).toHaveBeenCalledWith("ai_collab_submit",token,[{id,explicacao:"comentário válido"}]));
 await screen.findByText(/1 comentários gravados/);
});
it("rejeita resposta com campos inesperados ou ID repetido antes do envio",()=>{
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto",answer:"B"}]))).toThrow();
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto"},{id,explicacao:"outro"}]))).toThrow();
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"Z"}]))).toThrow();
 expect(parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"B",justificativa:"Motivo"}]))).toHaveLength(1);
});
it("mostra a criação de lote somente quando administrador",async()=>{
 f.admin=true;f.db.mockImplementation(async(name:string)=>({data:name==="ai_collab_areas"?[{area:"Cardiologia",available:100}]:[],error:null}));
 render(<ColaboracaoIA/>);expect(await screen.findByText("Gerar acesso temporário")).toBeInTheDocument();
 expect(await screen.findByText("Cardiologia (100)")).toBeInTheDocument();
});
