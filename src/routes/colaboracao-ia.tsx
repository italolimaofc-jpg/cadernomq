import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ShieldCheck, Copy, Plus, RotateCcw, RefreshCw, LockKeyhole } from "lucide-react";
import { useAdminRole } from "@/lib/account";
import { useSession } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import { newAccessToken, type QuestaoIA } from "@/lib/ai-collaboration";
export const Route=createFileRoute("/colaboracao-ia")({head:()=>({meta:[{title:"Colaboração com IA | Administração"},{name:"robots",content:"noindex,nofollow"}]}),component:ColaboracaoIA});
type Area={area:string;available:number};
type Grant={id:string;label:string;area:string;created_at:string;expires_at:string;revoked_at:string|null;total:number;reserved:number;applied:number;pending:number;rolled_back:number;quota:number};
type Detail={id:string;question:QuestaoIA;state:string;explicacao:string|null;resposta_proposta:string|null;justificativa:string|null;proposal_status:string;applied_at:string|null};
export function ColaboracaoIA(){
 const {data:isAdmin,isPending,isError}=useAdminRole();const {session,accountVersion}=useSession();
 if(!session)return <p role="alert" className="p-6 text-center">Entre com uma conta de administrador.</p>;
 if(isPending)return <p role="status" className="p-6 text-center">Verificando acesso…</p>;
 if(isError||!isAdmin)return <p role="alert" className="p-6 text-center">Acesso restrito a administradores.</p>;
 return <AdminIA key={session.user.id+":"+accountVersion}/>;
}
function AdminIA(){
 const [areas,setAreas]=useState<Area[]>([]),[grants,setGrants]=useState<Grant[]>([]);
 const [area,setArea]=useState(""),[label,setLabel]=useState(""),[count,setCount]=useState(50),[hours,setHours]=useState(24);
 const [url,setUrl]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState(""),[notice,setNotice]=useState("");
 const [selected,setSelected]=useState<Grant|null>(null),[details,setDetails]=useState<Detail[]>([]);
 async function refresh(){
   const [a,g]=await Promise.all([supabase.rpc("ai_collab_areas"),supabase.rpc("ai_collab_list")]);
   if(a.error||g.error)throw new Error("Não foi possível carregar os acessos. Verifique se a migração está aplicada.");
   setAreas(a.data as unknown as Area[]);setGrants(g.data as unknown as Grant[]);
 }
 useEffect(()=>{void refresh().catch(e=>setErr(e.message));},[]);
 async function run(action:()=>Promise<void>){setBusy(true);setErr("");setNotice("");try{await action();await refresh();}catch(e){setErr(e instanceof Error?e.message:"Não foi possível concluir.");}finally{setBusy(false);}}
 async function create(){
   setUrl("");setSelected(null);setDetails([]);
   await run(async()=>{const t=await newAccessToken();
   const r=await supabase.rpc("ai_collab_create",{p_hash:t.hash,p_label:label,p_area:area,p_count:count,p_hours:hours});
   if(r.error)throw new Error(r.error.code==="42501"?"Acesso restrito.":"Não foi possível reservar as questões. Confira a área e os limites.");
   const data=r.data as unknown as {reserved:number;expires_at:string};
   setUrl(window.location.origin+"/colaborar-ia#"+t.raw);setNotice(data.reserved+" questões reservadas. Copie o link agora; ele não será recuperável.");setLabel("");
   });
 }
 async function detail(g:Grant){
   setSelected(g);setDetails([]);
   const res=await supabase.rpc("ai_collab_details",{p_grant:g.id});
   if(res.error){setErr("Não foi possível carregar o histórico.");return;}
   setDetails(res.data as unknown as Detail[]);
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
     <p className="text-sm text-muted-foreground">Piloto: até 50 questões objetivas sem comentários e sem imagens, por acesso. A validade máxima é de 24 horas; questões reservadas não entram em outro lote.</p>
     <form onSubmit={e=>{e.preventDefault();void create();}} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Nome da IA<input className="block w-full rounded-md border bg-background p-2 mt-1" maxLength={80} value={label} required onChange={e=>setLabel(e.target.value)} placeholder="Ex.: Gemini ou Claude"/></label>
      <label className="text-sm">Área<select className="block w-full border rounded-md bg-background p-2 mt-1" value={area} required onChange={e=>setArea(e.target.value)}><option value="">Selecione</option>{areas.map(a=><option key={a.area} value={a.area}>{a.area} ({a.available})</option>)}</select></label>
      <label className="text-sm">Quantidade<input className="block w-full border rounded-md bg-background p-2 mt-1" type="number" min={1} max={50} value={count} required onChange={e=>setCount(Number(e.target.value))}/></label>
      <label className="text-sm">Validade em horas<input className="block w-full border rounded-md bg-background p-2 mt-1" type="number" min={1} max={24} value={hours} required onChange={e=>setHours(Number(e.target.value))}/></label>
      <button disabled={busy||!label.trim()||!area} className="sm:col-span-2 rounded-lg bg-primary text-primary-foreground font-medium p-3 disabled:opacity-50">Reservar lote e gerar link</button>
     </form>
     {url&&<div className="border border-primary/30 bg-primary/5 rounded-lg p-3 space-y-2"><p className="text-sm font-semibold flex items-center gap-2"><LockKeyhole size={16}/> Link exclusivo — copie antes de sair</p><input aria-label="Link temporário" value={url} readOnly className="w-full rounded-md border bg-background p-2 text-xs" onFocus={e=>e.target.select()}/><button className="chip" onClick={()=>void navigator.clipboard.writeText(url).then(()=>setNotice("Link copiado.")).catch(()=>setNotice("Selecione e copie o link manualmente."))}><Copy size={14}/> Copiar link</button><button onClick={()=>setUrl("")} className="ml-3 underline text-xs">Ocultar link</button></div>}
   </section>
   <section className="space-y-3"><h2 className="font-semibold">Acessos e histórico</h2>{!grants.length&&<p className="text-sm text-muted-foreground">Nenhum acesso criado.</p>}
     {grants.map(g=>{const active=!g.revoked_at&&Date.parse(g.expires_at)>Date.now();return <article key={g.id} className="paper-card p-4 space-y-2"><div className="flex flex-wrap items-center gap-2"><strong>{g.label}</strong><span className={"chip "+(active?"text-emerald-600":"text-muted-foreground")}>{active?"Ativo":g.revoked_at?"Revogado":"Expirado"}</span><span className="ml-auto text-xs text-muted-foreground">{new Date(g.expires_at).toLocaleString("pt-BR")}</span></div><p className="text-sm">{g.area} · {g.applied}/{g.total} gravados · {g.reserved} reservados · {g.pending} propostas</p><div className="flex flex-wrap gap-2"><button className="chip" disabled={busy} onClick={()=>void detail(g)}>Ver histórico</button>{active&&<button className="chip" disabled={busy} onClick={()=>void revoke(g)}>Revogar</button>}{g.applied>0&&<button className="chip text-destructive" disabled={busy} onClick={()=>void rollback(g)}><RotateCcw size={15}/> Reverter lote</button>}</div></article>;})}
   </section>
   {selected&&<section className="paper-card p-4 space-y-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Histórico: {selected.label}</h2><button className="chip" onClick={()=>{setSelected(null);setDetails([]);}}>Fechar</button></div>{details.map(row=><details key={row.id} className="border rounded-md p-3"><summary className="cursor-pointer text-sm font-medium">{row.question.assunto} · {row.state==="applied"?"Gravado":row.state==="reserved"?"Reservado":row.state==="rolled_back"?"Revertido":"Liberado"}{row.proposal_status==="pending"?" · Proposta pendente":""}</summary><div className="space-y-2 mt-2 text-sm"><p className="whitespace-pre-wrap">{row.question.enunciado}</p>{row.resposta_proposta&&<div className="bg-muted/40 rounded-md p-3"><p>Gabarito original: {row.question.resposta} · Proposto: {row.resposta_proposta}</p><p className="whitespace-pre-wrap">{row.justificativa}</p>{row.state==="applied"&&row.proposal_status==="pending"&&<div className="flex gap-2 mt-2"><button className="chip" disabled={busy} onClick={()=>void decide(row,true)}>Aprovar gabarito</button><button className="chip" disabled={busy} onClick={()=>void decide(row,false)}>Rejeitar</button></div>}</div>}{row.explicacao&&<pre className="whitespace-pre-wrap break-words text-xs max-h-80 overflow-auto">{row.explicacao}</pre>}</div></details>)}</section>}
 </main>;
}
