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
vi.mock("@/lib/ai-collaboration",async original=>({...await original<typeof import("@/lib/ai-collaboration")>(),portalRpc:f.rpc,downloadJson:f.download,newAccessToken:async()=>({raw:"a".repeat(64),hash:"b".repeat(64)})}));
const token="a".repeat(64),id="11111111-1111-1111-1111-111111111111";
const question={id,area:"Cardiologia",assunto:"Asma",enunciado:"Questão de teste",alternativas:[{letter:"A",text:"sim"}],resposta:"A"};
const sample={label:"IA piloto",area:"Cardiologia",expires_at:new Date(Date.now()+3600000).toISOString(),questions:[question],remaining:1,next_cursor:null};
beforeEach(()=>{f.rpc.mockReset();f.download.mockReset();f.db.mockReset();f.admin=false;f.logged=true;window.history.replaceState(null,"","/colaborar-ia");});
afterEach(cleanup);
it("não expõe a área administrativa a não administradores nem consulta a API",()=>{
 render(<ColaboracaoIA/>);expect(screen.getByRole("alert")).toHaveTextContent("Acesso restrito");expect(f.db).not.toHaveBeenCalled();
});
it("abre o lote pelo fragmento, retira o token da URL e envia JSON sem conta",async()=>{
 f.logged=false;f.rpc.mockImplementation(async(name:string)=>name==="ai_collab_read_page"?sample:{applied:1,already_applied:0});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 expect(await screen.findByText("IA piloto")).toBeInTheDocument();expect(window.location.hash).toBe("");expect(f.rpc).toHaveBeenCalledWith("ai_collab_read_page",token,{p_after:null,p_limit:50},expect.anything());
 fireEvent.click(screen.getByText("Baixar questões JSON"));await waitFor(()=>expect(f.download).toHaveBeenCalledWith("questoes-caderno-ia.json",[question]));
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
 f.admin=true;f.db.mockImplementation(async(name:string)=>({data:name==="ai_collab_facets"?{areas:[{area:"Cardiologia",available:100}],subjects:[{subject:"Asma",available:100}],available:100}:[],error:null}));
 render(<ColaboracaoIA/>);expect(await screen.findByText("Gerar acesso temporário")).toBeInTheDocument();
 expect(await screen.findByText("Cardiologia (100)")).toBeInTheDocument();
});

it("reserva todas as questões de um filtro sem limite de 50 e atualiza os assuntos",async()=>{
 f.admin=true;
 f.db.mockImplementation(async(name:string,args:Record<string,unknown>)=>{
   if(name==="ai_collab_facets")return {data:{areas:[{area:"Cardiologia",available:100},{area:"Pneumologia",available:80}],subjects:args["p_area"]==="Pneumologia"?[{subject:"Asma",available:80}]:[{subject:"Arritmias",available:100}],available:80},error:null};
   if(name==="ai_collab_create_filtered")return {data:{reserved:80,expires_at:sample.expires_at},error:null};
   return {data:[],error:null};
 });
 render(<ColaboracaoIA/>);
 await screen.findByText("Pneumologia (80)");
 fireEvent.change(screen.getByLabelText("Área"),{target:{value:"Pneumologia"}});
 await screen.findByText("Asma (80)");
 fireEvent.change(screen.getByLabelText("Assunto"),{target:{value:"Asma"}});
 await waitFor(()=>expect(f.db).toHaveBeenCalledWith("ai_collab_facets",expect.objectContaining({p_area:"Pneumologia",p_subject:"Asma"})));
 fireEvent.change(screen.getByLabelText("Gabarito"),{target:{value:"no"}});
 fireEvent.change(screen.getByLabelText("Comentário"),{target:{value:"yes"}});
 fireEvent.change(screen.getByLabelText("Atenção sinalizada pelo admin"),{target:{value:"yes"}});
 fireEvent.change(screen.getByLabelText("Nome da IA"),{target:{value:"Gemini"}});
 const submit=screen.getByRole("button",{name:"Reservar lote e gerar link"});
 await waitFor(()=>expect(submit).not.toBeDisabled());
 expect(screen.getByLabelText("Quantidade")).not.toHaveAttribute("max");
 fireEvent.click(submit);
 await waitFor(()=>expect(f.db).toHaveBeenCalledWith("ai_collab_create_filtered",expect.objectContaining({p_area:"Pneumologia",p_subject:"Asma",p_answer:"no",p_comment:"yes",p_attention:"yes",p_count:null,p_hours:24})));
 expect((await screen.findByLabelText("Link temporário") as HTMLInputElement).value).toContain("#"+token);
});

it("navega em lotes acima de 50 e volta à primeira página após enviar",async()=>{
 const secondId="22222222-2222-2222-2222-222222222222";
 const second={...question,id:secondId,resposta:null,explicacao:"comentário anterior",attention_required:true};
 let sent=false;
 f.rpc.mockImplementation(async(name:string,_token:string,args:{p_after?:string|null})=>{
   if(name==="ai_collab_submit"){sent=true;return {applied:1,already_applied:0};}
   if(args.p_after===id)return {...sample,questions:[second],remaining:51};
   return {...sample,questions:[question],remaining:sent?50:51,next_cursor:sent?null:id};
 });
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText(/51 questões pendentes/);
 fireEvent.click(screen.getByRole("button",{name:"Próxima"}));
 await screen.findByText(/Página 2/);
 expect(f.rpc).toHaveBeenCalledWith("ai_collab_read_page",token,{p_after:id,p_limit:50},expect.anything());
 fireEvent.click(screen.getByRole("button",{name:"Baixar questões JSON"}));
 await waitFor(()=>expect(f.download).toHaveBeenCalledWith("questoes-caderno-ia.json",[second]));
 fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify([{id:secondId,explicacao:"revisão",resposta_proposta:"B",justificativa:"Motivo"}])}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));
 await screen.findByText(/50 questões pendentes/);
 expect(screen.getByText(/Página 1/)).toBeInTheDocument();
 expect(f.rpc).toHaveBeenLastCalledWith("ai_collab_read_page",token,{p_after:null,p_limit:50},expect.anything());
});

it("carrega todo o histórico administrativo por páginas, inclusive propostas de gabarito ausente",async()=>{
 f.admin=true;
 const grant={id:"grant",label:"Lote extenso",area:"Todas",expires_at:sample.expires_at,revoked_at:null,total:81,applied:1,reserved:80,pending:1};
 const detail={id,question:{...question,resposta:null},state:"applied",explicacao:"novo comentário",resposta_proposta:"A",justificativa:"Revisado",proposal_status:"pending"};
 f.db.mockImplementation(async(name:string,args:Record<string,unknown>)=>{
   if(name==="ai_collab_facets")return {data:{areas:[],subjects:[],available:0},error:null};
   if(name==="ai_collab_list")return {data:[grant],error:null};
   if(name==="ai_collab_details_page")return {data:args["p_after"]?{items:[{...detail,id:"other",question:{...question,assunto:"Dislipidemias"}}],next_cursor:null}:{items:[detail],next_cursor:id},error:null};
   return {data:null,error:null};
 });
 render(<ColaboracaoIA/>);
 fireEvent.click(await screen.findByText("Ver histórico"));
 expect(await screen.findByText(/Gabarito original: Sem gabarito/)).toBeInTheDocument();
 fireEvent.click(screen.getByText("Carregar mais questões do histórico"));
 expect(await screen.findByText(/Dislipidemias/)).toBeInTheDocument();
 expect(f.db).toHaveBeenCalledWith("ai_collab_details_page",{p_grant:"grant",p_after:id,p_limit:50});
 expect(screen.queryByText("Carregar mais questões do histórico")).not.toBeInTheDocument();
});

it("baixa imagens somente quando solicitadas e mantém o JSON completo na exportação",async()=>{
 const withImage={...question,tipo:"discursiva",imagens_count:2,resposta:""};
 f.rpc.mockImplementation(async(name:string,_token:string,args:{p_index?:number})=>{
   if(name==="ai_collab_image")return {indice:args.p_index,imagem:"data:image/png;base64,"+(args.p_index===1?"AAAA":"BBBB")};
   return {...sample,questions:[withImage]};
 });
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");
 expect(f.rpc.mock.calls.some(c=>c[0]==="ai_collab_image")).toBe(false);
 fireEvent.click(screen.getByText("Baixar questões JSON"));
 await waitFor(()=>expect(f.download).toHaveBeenCalledWith("questoes-caderno-ia.json",[{...withImage,imagens:["data:image/png;base64,AAAA","data:image/png;base64,BBBB"]}]));
 expect(f.rpc).toHaveBeenCalledWith("ai_collab_image",token,{p_id:id,p_index:1},expect.anything());
 expect(f.rpc).toHaveBeenCalledWith("ai_collab_image",token,{p_id:id,p_index:2},expect.anything());
 expect(screen.getByText(/Imagens carregadas|Esta página contém questões com imagens/)).toBeInTheDocument();
});
it("aceita gabaritos certos/errados e sequências V/F sem permitir campos extras",()=>{
 expect(parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"VFFV",justificativa:"Análise"}]))).toHaveLength(1);
 expect(parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"F",justificativa:"Análise"}]))).toHaveLength(1);
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"VZ",justificativa:"Análise"}]))).toThrow();
});
