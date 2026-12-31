import { LoadingBlock, LoadingLine } from "@/components/ui/skeleton";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Copy, Plus, RotateCcw, RefreshCw, LockKeyhole } from "lucide-react";
import { FacetPicker } from "@/components/FacetPicker";
import { useAdminRole } from "@/lib/account";
import { useSession } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import { newAccessToken, PAGE_SIZE, type QuestaoIA, type FiltroIA, type FacetasIA } from "@/lib/ai-collaboration";
export const Route=createFileRoute("/colaboracao-ia")({head:()=>({meta:[{title:"Colaboração com IA | Administração"},{name:"robots",content:"noindex,nofollow"}]}),component:ColaboracaoIA});
type Grant={id:string;label:string;area:string;created_at:string;expires_at:string;revoked_at:string|null;total:number;reserved:number;applied:number;pending:number;rolled_back:number;quota:number};
type Detail={id:string;question:QuestaoIA;state:string;explicacao:string|null;resposta_proposta:string|null;justificativa:string|null;proposal_status:string;applied_at:string|null};
export function ColaboracaoIA(){
 const {data:isAdmin,isPending,isError}=useAdminRole();const {session,accountVersion}=useSession();
 if(!session)return <p role="alert" className="p-6 text-center">Entre com uma conta de administrador.</p>;
 if(isPending)return <LoadingBlock kind="text" label="Verificando acesso…" />;
 if(isError||!isAdmin)return <p role="alert" className="p-6 text-center">Acesso restrito a administradores.</p>;
 return <AdminIA key={session.user.id+":"+accountVersion}/>;
}
function AdminIA(){
 const [facets,setFacets]=useState<FacetasIA|null>(null),[grants,setGrants]=useState<Grant[]>([]);
 const [facetsLoading,setFacetsLoading]=useState(true),[facetRefresh,setFacetRefresh]=useState(0);
 const [areas,setAreas]=useState<string[]>([]),[subjects,setSubjects]=useState<string[]>([]),[label,setLabel]=useState(""),[count,setCount]=useState(""),[hours,setHours]=useState(24);
 const [answer,setAnswer]=useState<FiltroIA>("all"),[comment,setComment]=useState<FiltroIA>("no"),[attention,setAttention]=useState<FiltroIA>("all");
 const [url,setUrl]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState(""),[notice,setNotice]=useState("");
 const [selected,setSelected]=useState<Grant|null>(null),[details,setDetails]=useState<Detail[]>([]);
 const [detailNext,setDetailNext]=useState<string|null>(null),[detailLoading,setDetailLoading]=useState(false);
 const detailVersion=useRef(0);
 const scope={p_areas:areas,p_subjects:subjects,p_answer:answer,p_comment:comment,p_attention:attention};
 function changeAreas(next:string[]){
   setAreas(next);
   if(next.length&&facets)setSubjects(current=>current.filter(subject=>facets.subjects.some(entry=>entry.subject===subject&&entry.areas.some(area=>next.includes(area)))));
 }
 const changeSubject=(value:string)=>setSubjects(current=>current.includes(value)?current.filter(item=>item!==value):[...current,value]);
 const subjectChoices=(facets?.subjects??[]).filter(entry=>!areas.length||entry.areas.some(area=>areas.includes(area)));
 const historyTotals=grants.reduce((sum,g)=>({applied:sum.applied+g.applied,pending:sum.pending+g.pending}),{applied:0,pending:0});
 const historyByLabel=new Map<string,{links:number;applied:number;pending:number}>();
 for(const grant of grants){
   const current=historyByLabel.get(grant.label)??{links:0,applied:0,pending:0};
   historyByLabel.set(grant.label,{links:current.links+1,applied:current.applied+grant.applied,pending:current.pending+grant.pending});
 }
 const repeatedLabels=[...historyByLabel].filter(([,total])=>total.links>1);
 const formatCount=(n:number)=>n.toLocaleString("pt-BR");
 const validCount=count.trim()===""||(Number.isSafeInteger(Number(count))&&Number(count)>=1&&Number(count)<=2147483647);
 const canCreate=!busy&&!facetsLoading&&!!facets?.available&&!!label.trim()&&validCount&&Number.isInteger(hours)&&hours>=1&&hours<=24;
 async function refresh(updateFacets=true){
   const g=await supabase.rpc("ai_collab_list");
   if(g.error)throw new Error("Não foi possível carregar os acessos. Verifique se a migração está aplicada.");
   setGrants(g.data as unknown as Grant[]);if(updateFacets)setFacetRefresh(v=>v+1);
 }
 useEffect(()=>{void refresh(false).catch(e=>setErr(e.message));},[]);
 useEffect(()=>{
   let cancelled=false;
   setFacetsLoading(true);
   void Promise.resolve(supabase.rpc("ai_collab_facets_multi" as never,{p_areas:areas,p_subjects:subjects,p_answer:answer,p_comment:comment,p_attention:attention} as never)).then(r=>{
     if(cancelled)return;
     if(r.error){setFacets(null);setErr("Não foi possível carregar as questões elegíveis.");return;}
     setFacets(r.data as unknown as FacetasIA);
   }).catch(()=>{if(!cancelled){setFacets(null);setErr("Não foi possível carregar as questões elegíveis.");}}).finally(()=>{if(!cancelled)setFacetsLoading(false);});
   return ()=>{cancelled=true;};
 },[areas,subjects,answer,comment,attention,facetRefresh]);
 async function run(action:()=>Promise<void>){setBusy(true);setErr("");setNotice("");try{await action();await refresh();}catch(e){setErr(e instanceof Error?e.message:"Não foi possível concluir.");}finally{setBusy(false);}}
 async function create(){
   setUrl("");closeDetails();
   await run(async()=>{const t=await newAccessToken();
   const r=await supabase.rpc("ai_collab_create_multi" as never,{p_hash:t.hash,p_label:label,...scope,p_count:count.trim()?Number(count):null,p_hours:hours} as never);
   if(r.error)throw new Error(r.error.code==="42501"?"Acesso restrito.":"Não foi possível reservar as questões. Confira os filtros e a disponibilidade.");
   const data=r.data as unknown as {reserved:number;expires_at:string};
   setUrl(window.location.origin+"/colaborar-ia#"+t.raw);setNotice(data.reserved+" questões reservadas. Copie o link agora; ele não será recuperável.");setLabel("");
   });
 }
 function closeDetails(){detailVersion.current++;setSelected(null);setDetails([]);setDetailNext(null);setDetailLoading(false);}
 async function detail(g:Grant,after:string|null=null,append=false){
   const version=++detailVersion.current;
   setSelected(g);setDetailLoading(true);
   if(!append){setDetails([]);setDetailNext(null);}
   try{
     const res=await supabase.rpc("ai_collab_details_page",{p_grant:g.id,p_after:after,p_limit:PAGE_SIZE});
     if(version!==detailVersion.current)return;
     if(res.error)throw new Error("Não foi possível carregar o histórico.");
     const data=res.data as unknown as {items:Detail[];next_cursor:string|null};
     setDetails(old=>append?[...old,...data.items]:data.items);setDetailNext(data.next_cursor);
   }catch(e){if(version===detailVersion.current)setErr(e instanceof Error?e.message:"Não foi possível carregar o histórico.");}
   finally{if(version===detailVersion.current)setDetailLoading(false);}
 }
 async function revoke(g:Grant){if(!window.confirm("Revogar este acesso e liberar questões ainda não respondidas?"))return;
   setUrl("");await run(async()=>{const r=await supabase.rpc("ai_collab_revoke",{p_grant:g.id});if(r.error)throw new Error("Falha na revogação.");setNotice("Acesso revogado. Comentários já gravados foram preservados.");if(selected?.id===g.id)await detail(g);});}
 async function rollback(g:Grant){if(!window.confirm("Revogar o acesso e desfazer os comentários e gabaritos aprovados deste lote? Alterações humanas posteriores serão preservadas."))return;
   setUrl("");await run(async()=>{const r=await supabase.rpc("ai_collab_rollback",{p_grant:g.id});if(r.error)throw new Error("Falha ao reverter.");const a=r.data as unknown as {reverted:number;conflicts:number};setNotice(a.reverted+" questões revertidas. "+a.conflicts+" com alterações posteriores foram preservadas.");if(selected?.id===g.id)await detail(g);});}
 async function decide(row:Detail,approve:boolean){if(!selected)return;const g=selected;if(approve&&!window.confirm("Aplicar o gabarito proposto "+row.resposta_proposta+" a esta questão?"))return;
   await run(async()=>{const r=await supabase.rpc("ai_collab_decide",{p_grant:g.id,p_id:row.id,p_approve:approve});if(r.error)throw new Error(r.error.code==="40001"?"A questão foi alterada desde o envio. Revise manualmente.":"Não foi possível registrar a decisão.");setNotice(approve?"Gabarito atualizado.":"Proposta rejeitada; gabarito original preservado.");await detail(g);});}
 return <main className="space-y-5 pb-10">
   <header className="flex items-center gap-3"><span className="rounded-xl bg-primary/10 text-primary p-3"><ShieldCheck size={24}/></span><div><p className="text-xs uppercase tracking-widest text-muted-foreground">Administração</p><h1 className="page-title">Colaboração com IA</h1><p className="text-sm text-muted-foreground">Distribua lotes de comentários sem compartilhar acesso ao banco.</p></div><button disabled={busy} className="chip ml-auto" onClick={()=>void run(async()=>{})}><RefreshCw size={16}/> Atualizar</button></header>
   {err&&<p role="alert" className="paper-card p-4 text-destructive">{err}</p>}{notice&&<p role="status" className="paper-card p-4">{notice}</p>}
   <section className="paper-card p-5 space-y-4"><h2 className="font-semibold flex items-center gap-2"><Plus size={18}/> Gerar acesso temporário</h2>
     <p className="text-sm text-muted-foreground">Reserve questões de todos os tipos, com ou sem imagens, gabarito e comentário. Não há limite de questões por link: elas são entregues em páginas de até 50. A validade máxima é de 24 horas; questões reservadas não entram em outro lote.</p>
     <form onSubmit={e=>{e.preventDefault();if(canCreate)void create();}} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Nome da IA<input className="block w-full rounded-md border bg-background p-2 mt-1" maxLength={80} value={label} required onChange={e=>setLabel(e.target.value)} placeholder="Ex.: Gemini ou Claude"/></label>
      <div className="min-w-0 space-y-1">
       <FacetPicker label="Áreas" selected={areas} options={(facets?.areas??[]).map(entry=>entry.area)} counts={Object.fromEntries((facets?.areas??[]).map(entry=>[entry.area,entry.available]))}
         disabled={busy} onChange={value=>changeAreas(areas.includes(value)?areas.filter(item=>item!==value):[...areas,value])} onClear={()=>changeAreas([])} />
       <p className="break-words text-xs text-muted-foreground">{areas.length?areas.join(", "):"Todas as áreas"}</p>
      </div>
      <div className="min-w-0 space-y-1">
       <FacetPicker label="Assuntos" selected={subjects} options={subjectChoices.map(entry=>entry.subject)} counts={Object.fromEntries(subjectChoices.map(entry=>[entry.subject,entry.available]))}
         disabled={busy} onChange={changeSubject} onClear={()=>setSubjects([])} />
       <p className="break-words text-xs text-muted-foreground">{subjects.length?subjects.join(", "):"Todos os assuntos"}</p>
      </div>
      {([{label:"Gabarito",value:answer,onChange:setAnswer},{label:"Comentário",value:comment,onChange:setComment},{label:"Atenção sinalizada pelo admin",value:attention,onChange:setAttention}] as const).map(f=><label key={f.label} className="text-sm">{f.label}<select className="block w-full border rounded-md bg-background p-2 mt-1" value={f.value} disabled={busy} onChange={e=>f.onChange(e.target.value as FiltroIA)}><option value="all">Todos</option><option value="yes">Sim</option><option value="no">Não</option></select></label>)}
      <label className="text-sm">Quantidade<input className="block w-full border rounded-md bg-background p-2 mt-1" type="number" min={1} step={1} value={count} placeholder="Todas filtradas" onChange={e=>setCount(e.target.value)}/></label>
      <label className="text-sm">Validade em horas<input className="block w-full border rounded-md bg-background p-2 mt-1" type="number" min={1} max={24} value={hours} required onChange={e=>setHours(Number(e.target.value))}/></label>
      <p role="status" className="sm:col-span-2 text-sm text-muted-foreground">{facetsLoading&&!facets?<LoadingLine label="Calculando questões elegíveis..." />:facets?facets.available.toLocaleString("pt-BR")+" questões elegíveis": "Disponibilidade não carregada."}{count.trim()&&facets&&Number(count)>facets.available?" A quantidade será ajustada à disponibilidade.":""}</p>
      <button disabled={!canCreate} className="sm:col-span-2 rounded-lg bg-primary text-primary-foreground font-medium p-3 disabled:opacity-50">Reservar lote e gerar link</button>
     </form>
     {url&&<div className="border border-primary/30 bg-primary/5 rounded-lg p-3 space-y-2"><p className="text-sm font-semibold flex items-center gap-2"><LockKeyhole size={16}/> Link exclusivo — copie antes de sair</p><input aria-label="Link temporário" value={url} readOnly className="w-full rounded-md border bg-background p-2 text-xs" onFocus={e=>e.target.select()}/><button className="chip" onClick={()=>void navigator.clipboard.writeText(url).then(()=>setNotice("Link copiado.")).catch(()=>setNotice("Selecione e copie o link manualmente."))}><Copy size={14}/> Copiar link</button><button onClick={()=>setUrl("")} className="ml-3 underline text-xs">Ocultar link</button></div>}
   </section>
   <section className="space-y-3"><h2 className="font-semibold">Acessos e histórico</h2>{!grants.length&&<p className="text-sm text-muted-foreground">Nenhum acesso criado.</p>}
     {grants.length>0&&<div className="paper-card p-4 space-y-2 text-sm">
      <h3 className="font-semibold">Acumulado dos links</h3>
      <p>{formatCount(historyTotals.applied)} comentários gravados · {formatCount(historyTotals.pending)} propostas pendentes</p>
      <p className="text-xs text-muted-foreground">Soma dos links do histórico, não uma contagem de questões únicas. Cada link mostra suas próprias aplicações e reservas.</p>
      {repeatedLabels.length>0&&<ul className="text-xs text-muted-foreground">
       {repeatedLabels.map(([label,total])=><li key={label} className="break-words">{label} ({total.links} links): {formatCount(total.applied)} comentários gravados · {formatCount(total.pending)} propostas pendentes</li>)}
      </ul>}
     </div>}
     {grants.map(g=>{const active=!g.revoked_at&&Date.parse(g.expires_at)>Date.now();return <article key={g.id} className="paper-card p-4 space-y-2"><div className="flex flex-wrap items-center gap-2"><strong>{g.label}</strong><span className={"chip "+(active?"text-emerald-600":"text-muted-foreground")}>{active?"Ativo":g.revoked_at?"Revogado":"Expirado"}</span><span className="ml-auto text-xs text-muted-foreground">{new Date(g.expires_at).toLocaleString("pt-BR")}</span></div><p className="text-sm">{g.area} · {formatCount(g.applied)}/{formatCount(g.total)} gravados neste link · {formatCount(g.reserved)} reservados · {formatCount(g.pending)} propostas pendentes neste link</p><div className="flex flex-wrap gap-2"><button className="chip" disabled={busy} onClick={()=>void detail(g)}>Ver histórico</button>{active&&<button className="chip" disabled={busy} onClick={()=>void revoke(g)}>Revogar</button>}{g.applied>0&&<button className="chip text-destructive" disabled={busy} onClick={()=>void rollback(g)}><RotateCcw size={15}/> Reverter lote</button>}</div></article>;})}
   </section>
   {selected&&<section className="paper-card p-4 space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Histórico: {selected.label}</h2><button className="chip" onClick={closeDetails}>Fechar</button></div>{details.map(row=><details key={row.id} className="border rounded-md p-3"><summary className="cursor-pointer text-sm font-medium">{row.question.assunto} · {row.state==="applied"?"Gravado":row.state==="reserved"?"Reservado":row.state==="rolled_back"?"Revertido":"Liberado"}{row.proposal_status==="pending"?" · Proposta pendente":""}</summary><div className="space-y-2 mt-2 text-sm"><p className="whitespace-pre-wrap">{row.question.enunciado}</p>{row.resposta_proposta&&<div className="bg-muted/40 rounded-md p-3"><p>Gabarito original: {row.question.resposta||"Sem gabarito"} · Proposto: {row.resposta_proposta}</p><p className="whitespace-pre-wrap">{row.justificativa}</p>{row.state==="applied"&&row.proposal_status==="pending"&&<div className="flex gap-2 mt-2"><button className="chip" disabled={busy} onClick={()=>void decide(row,true)}>Aprovar gabarito</button><button className="chip" disabled={busy} onClick={()=>void decide(row,false)}>Rejeitar</button></div>}</div>}{row.explicacao&&<pre className="whitespace-pre-wrap break-words text-xs max-h-80 overflow-auto">{row.explicacao}</pre>}</div></details>)}{detailLoading&&<LoadingBlock kind="list" label="Carregando histórico..." />}{detailNext&&<button className="chip" disabled={detailLoading||busy} onClick={()=>void detail(selected,detailNext,true)}>Carregar mais questões do histórico</button>}</section>}
 </main>;
}
