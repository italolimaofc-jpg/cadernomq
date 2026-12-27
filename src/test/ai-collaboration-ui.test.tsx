import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PortalIA } from "@/routes/colaborar-ia";
import { ColaboracaoIA } from "@/routes/colaboracao-ia";
import { parseSubmission, splitSubmission, MAX_BATCH_BYTES } from "@/lib/ai-collaboration";
const f=vi.hoisted(()=>({rpc:vi.fn(),download:vi.fn(),downloadAll:vi.fn(),downloadArchive:vi.fn(),admin:false,logged:true,db:vi.fn()}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=>()=>({})}));
vi.mock("@/components/FacetPicker",()=>({FacetPicker:({label,selected,options,onChange}:{
 label:string;selected:string[];options:string[];onChange:(value:string)=>void;
})=><fieldset aria-label={label}>{options.map(value=><label key={value}>
 <input type="checkbox" checked={selected.includes(value)} onChange={()=>onChange(value)} />{value}
</label>)}</fieldset>}));
vi.mock("@/lib/account",()=>({useAdminRole:()=>({data:f.admin,isPending:false,isError:false})}));
vi.mock("@/lib/store",()=>({useSession:()=>({session:f.logged?{user:{id:"admin"}}:null,accountVersion:1})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:f.db}}));
vi.mock("@/lib/ai-collaboration",async original=>({...await original<typeof import("@/lib/ai-collaboration")>(),portalRpc:f.rpc,downloadJson:f.download,downloadAllReservedQuestions:f.downloadAll,downloadReservedArchive:f.downloadArchive,newAccessToken:async()=>({raw:"a".repeat(64),hash:"b".repeat(64)})}));
const token="a".repeat(64),id="11111111-1111-1111-1111-111111111111";
const question={id,area:"Cardiologia",assunto:"Asma",enunciado:"Questão de teste",alternativas:[{letter:"A",text:"sim"}],resposta:"A"};
const sample={label:"IA piloto",area:"Cardiologia",expires_at:new Date(Date.now()+3600000).toISOString(),questions:[question],remaining:1,next_cursor:null};
beforeEach(()=>{f.rpc.mockReset();f.download.mockReset();f.downloadAll.mockReset();f.downloadArchive.mockReset();f.db.mockReset();f.admin=false;f.logged=true;window.history.replaceState(null,"","/colaborar-ia");});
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
 await waitFor(()=>expect(f.rpc).toHaveBeenCalledWith("ai_collab_submit",token,[{id,explicacao:"comentário válido"}],expect.anything()));
 await screen.findByText(/1 comentários gravados/);
});
it("rejeita resposta com campos inesperados ou ID repetido antes do envio",()=>{
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto",answer:"B"}]))).toThrow();
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto"},{id,explicacao:"outro"}]))).toThrow();
 expect(()=>parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"Z"}]))).toThrow();
 expect(parseSubmission(JSON.stringify([{id,explicacao:"texto",resposta_proposta:"B",justificativa:"Motivo"}]))).toHaveLength(1);
});
it("mostra a criação de lote somente quando administrador",async()=>{
 f.admin=true;f.db.mockImplementation(async(name:string)=>({data:name==="ai_collab_facets_multi"?{areas:[{area:"Cardiologia",available:100}],subjects:[{subject:"Asma",available:100,areas:["Cardiologia"]}],available:100}:[],error:null}));
 render(<ColaboracaoIA/>);expect(await screen.findByText("Gerar acesso temporário")).toBeInTheDocument();
 expect(await screen.findByRole("checkbox",{name:"Cardiologia"})).toBeInTheDocument();
});

it("reserva mais de uma área e assunto, preservando só assuntos compatíveis",async()=>{
 f.admin=true;
 const availableAreas=[{area:"Cardiologia",available:100},{area:"Pneumologia",available:80}];
 const availableSubjects=[{subject:"Asma",available:80,areas:["Pneumologia"]},{subject:"Arritmias",available:100,areas:["Cardiologia"]}];
 f.db.mockImplementation(async(name:string)=>{
   if(name==="ai_collab_facets_multi")return {data:{areas:availableAreas,subjects:availableSubjects,available:80},error:null};
   if(name==="ai_collab_create_multi")return {data:{reserved:80,expires_at:sample.expires_at},error:null};
   return {data:[],error:null};
 });
 render(<ColaboracaoIA/>);
 fireEvent.click(await screen.findByRole("checkbox",{name:"Cardiologia"}));
 expect(screen.queryByRole("checkbox",{name:"Asma"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("checkbox",{name:"Arritmias"}));
 fireEvent.click(screen.getByRole("checkbox",{name:"Pneumologia"}));
 fireEvent.click(screen.getByRole("checkbox",{name:"Asma"}));
 await waitFor(()=>expect(f.db).toHaveBeenCalledWith("ai_collab_facets_multi",expect.objectContaining({p_areas:["Cardiologia","Pneumologia"],p_subjects:["Arritmias","Asma"]})));
 fireEvent.click(screen.getByRole("checkbox",{name:"Cardiologia"}));
 expect(screen.queryByRole("checkbox",{name:"Arritmias"})).not.toBeInTheDocument();
 expect(screen.getByRole("checkbox",{name:"Asma"})).toBeChecked();
 fireEvent.click(screen.getByRole("checkbox",{name:"Cardiologia"}));
 fireEvent.click(screen.getByRole("checkbox",{name:"Arritmias"}));
 fireEvent.change(screen.getByLabelText("Gabarito"),{target:{value:"no"}});
 fireEvent.change(screen.getByLabelText("Comentário"),{target:{value:"yes"}});
 fireEvent.change(screen.getByLabelText("Atenção sinalizada pelo admin"),{target:{value:"yes"}});
 fireEvent.change(screen.getByLabelText("Nome da IA"),{target:{value:"Gemini"}});
 const submit=screen.getByRole("button",{name:"Reservar lote e gerar link"});
 await waitFor(()=>expect(submit).not.toBeDisabled());
 expect(screen.getByLabelText("Quantidade")).not.toHaveAttribute("max");
 fireEvent.click(submit);
 await waitFor(()=>expect(f.db).toHaveBeenCalledWith("ai_collab_create_multi",expect.objectContaining({p_areas:["Pneumologia","Cardiologia"],p_subjects:["Asma","Arritmias"],p_answer:"no",p_comment:"yes",p_attention:"yes",p_count:null,p_hours:24})));
 expect((await screen.findByLabelText("Link temporário") as HTMLInputElement).value).toContain("#"+token);
});

it("oferece download completo sem alterar a página atual nem os comentários",async()=>{
 f.rpc.mockResolvedValue(sample);
 f.downloadAll.mockImplementation(async(_token:string,_signal:AbortSignal,onProgress:(count:number)=>void)=>{onProgress(80);return 80;});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 const all=await screen.findByRole("button",{name:"Baixar todas as questões reservadas"});
 fireEvent.click(all);
 expect(await screen.findByText("80 questões baixadas no JSON.")).toBeInTheDocument();
 expect(f.downloadAll).toHaveBeenCalledWith(token,expect.any(AbortSignal),expect.any(Function),false);
 expect(screen.getByText(/Página 1/)).toBeInTheDocument();
 expect(f.rpc).toHaveBeenCalledTimes(1);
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
   if(name==="ai_collab_facets_multi")return {data:{areas:[],subjects:[],available:0},error:null};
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

const makeItems=(count:number,explanation="Comentario de teste")=>Array.from({length:count},(_,i)=>({id:"00000000-0000-4000-8000-"+(i+1).toString(16).padStart(12,"0"),explicacao:explanation}));
it("divide mil comentarios em lotes internos e preserva todos os IDs",()=>{
 const items=makeItems(1000);
 const batches=splitSubmission(parseSubmission(JSON.stringify(items)));
 expect(batches).toHaveLength(20);
 expect(batches.every(b=>b.length<=50)).toBe(true);
 expect(batches.flat()).toEqual(items);
});
it("divide pelo tamanho UTF-8 antes de atingir 50 itens",()=>{
 const items=makeItems(80,"ação ".repeat(8500));
 const batches=splitSubmission(parseSubmission(JSON.stringify(items)));
 expect(batches.length).toBeGreaterThan(2);
 expect(batches.every(b=>new TextEncoder().encode(JSON.stringify(b)).length<=MAX_BATCH_BYTES-10000)).toBe(true);
 expect(batches.flat()).toEqual(items);
 expect(()=>splitSubmission(makeItems(1,"x".repeat(MAX_BATCH_BYTES)))).toThrow(/excede/);
});
it("rejeita duplicidade em paginas diferentes",()=>{
 const items=makeItems(101);items[100]={...items[0]!};
 expect(()=>parseSubmission(JSON.stringify(items))).toThrow(/repetido/);
});
it("envia comentarios de varias paginas sequencialmente",async()=>{
 const items=makeItems(125);let active=0,maxActive=0;
 f.rpc.mockImplementation(async(name:string,_token:string,args:unknown)=>{
   if(name==="ai_collab_read_page")return {...sample,remaining:125};
   if(name==="ai_collab_submit"){active++;maxActive=Math.max(active,maxActive);await Promise.resolve();active--;return {applied:(args as unknown[]).length,already_applied:0};}
   throw new Error("Unexpected RPC");
 });
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");
 fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify(items)}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));
 await screen.findByText(/125 comentários gravados/);
 const calls=f.rpc.mock.calls.filter(c=>c[0]==="ai_collab_submit");
 expect(calls.map(c=>c[2].length)).toEqual([50,50,25]);
 expect(calls.flatMap(c=>c[2])).toEqual(items);expect(maxActive).toBe(1);
});
it("mantem confirmados, baixa pendentes e retoma o lote nao confirmado",async()=>{
 const items=makeItems(125);let attempts=0;
 f.rpc.mockImplementation(async(name:string,_token:string,args:unknown)=>{
   if(name==="ai_collab_read_page")return {...sample,remaining:125};
   if(name==="ai_collab_submit"){attempts++;if(attempts===2)throw new Error("Falha de conexão");return {applied:(args as unknown[]).length,already_applied:0};}
   throw new Error("Unexpected RPC");
 });
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify(items)}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));
 await screen.findByText(/50 de 125 confirmados/);await screen.findByText(/Falha de conexão/);
 expect(f.rpc.mock.calls.filter(c=>c[0]==="ai_collab_submit")).toHaveLength(2);
 fireEvent.click(screen.getByText("Baixar comentários pendentes"));expect(f.download).toHaveBeenCalledWith("comentarios-caderno-pendentes.json",items.slice(50));
 fireEvent.click(screen.getByText("Retomar envio"));await screen.findByText(/125 comentários gravados/);
 const calls=f.rpc.mock.calls.filter(c=>c[0]==="ai_collab_submit");
 expect(calls.map(c=>c[2].length)).toEqual([50,50,50,25]);expect(calls[2]![2]).toEqual(calls[1]![2]);
});
it("preserva pendentes se a confirmacao do servidor for incompleta",async()=>{
 const items=makeItems(60);
 f.rpc.mockImplementation(async(name:string)=>name==="ai_collab_read_page"?{...sample,remaining:60}:{applied:2,already_applied:0});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify(items)}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));await screen.findByText(/Não foi possível confirmar o último lote/);
 expect(screen.getByText(/0 de 60 confirmados/)).toBeInTheDocument();
 fireEvent.click(screen.getByText("Baixar comentários pendentes"));expect(f.download).toHaveBeenCalledWith("comentarios-caderno-pendentes.json",items);
});
it("pausa depois da confirmacao do lote atual",async()=>{
 const items=makeItems(75);let resolveReceipt:(v:{applied:number;already_applied:number})=>void=()=>{};let calls=0;
 f.rpc.mockImplementation(async(name:string,_token:string,args:unknown)=>{
   if(name==="ai_collab_read_page")return {...sample,remaining:75};
   if(name==="ai_collab_submit"){calls++;if(calls===1)return new Promise(resolve=>{resolveReceipt=resolve;});return {applied:(args as unknown[]).length,already_applied:0};}
   throw new Error("Unexpected RPC");
 });
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");fireEvent.change(screen.getByRole("textbox",{name:"Comentários em JSON"}),{target:{value:JSON.stringify(items)}});
 fireEvent.click(screen.getByText("Validar e enviar comentários"));await waitFor(()=>expect(calls).toBe(1));
 fireEvent.click(screen.getByText("Pausar envio"));resolveReceipt({applied:50,already_applied:0});await screen.findByText(/Envio pausado/);expect(calls).toBe(1);
 fireEvent.click(screen.getByText("Retomar envio"));await screen.findByText(/75 comentários gravados/);expect(calls).toBe(2);
});

it("aceita arquivo JSON maior que o limite de um lote sem exibir todo o texto",async()=>{
 const items=makeItems(120,"Comentário ".repeat(1500));
 const json=JSON.stringify(items);
 expect(new TextEncoder().encode(json).length).toBeGreaterThan(MAX_BATCH_BYTES);
 const file=new File([json],"comentarios-extensos.json",{type:"application/json"});
 Object.defineProperty(file,"text",{value:async()=>json});
 f.rpc.mockImplementation(async(name:string,_token:string,args:unknown)=>name==="ai_collab_read_page"?{...sample,remaining:120}:{applied:(args as unknown[]).length,already_applied:0});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 await screen.findByText("IA piloto");
 fireEvent.change(screen.getByLabelText("Selecionar arquivo JSON"),{target:{files:[file]}});
 await screen.findByText(/comentarios-extensos.json/);
 expect(screen.queryByRole("textbox",{name:"Comentários em JSON"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByText("Validar e enviar comentários"));
 await screen.findByText(/120 comentários gravados/);
 const calls=f.rpc.mock.calls.filter(c=>c[0]==="ai_collab_submit");
 expect(calls.length).toBeGreaterThan(1);
 expect(calls.flatMap(c=>c[2])).toEqual(items);
 expect(calls.every(c=>c[2].length<=50&&new TextEncoder().encode(JSON.stringify(c[2])).length<MAX_BATCH_BYTES)).toBe(true);
});
it("padroniza os titulos equivalentes em Markdown sem modificar o texto do comentario",()=>{
 const original="## Resumo do conteúdo\n\nResumo.\n\n## Resolução\nConteúdo clínico.\n## Pontos-chave para prova\nDicas.\n## Atenção\nNota.\n## Fontes consultadas\nReferências.";
 const expected=original.replace(/^## (.+)$/gm,"**$1**");
 expect(parseSubmission(JSON.stringify([{id,explicacao:original}]))[0]!.explicacao).toEqual(expected);
});

it("usa ZIP em reservas grandes sem pedir imagens uma a uma",async()=>{
 f.rpc.mockResolvedValue({...sample,remaining:22008});
 f.downloadArchive.mockImplementation(async(_token:string,_signal:AbortSignal,progress:(n:number)=>void)=>{progress(22008);return 22008;});
 window.history.replaceState(null,"","/colaborar-ia#"+token);render(<PortalIA/>);
 fireEvent.click(await screen.findByRole("button",{name:"Baixar todas as questões reservadas"}));
 await screen.findByText(/22008 questões baixadas no ZIP/);
 expect(f.downloadArchive).toHaveBeenCalledWith(token,expect.any(AbortSignal),expect.any(Function));
 expect(f.downloadAll).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(1);
});