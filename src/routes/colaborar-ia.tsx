import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Download, Copy, Upload, CheckCircle2, RefreshCw, ChevronLeft, ChevronRight } from "lucide-react";
import { INSTRUCOES_IA, MAX_BATCH_BYTES, PAGE_SIZE, type AcessoIA, type QuestaoIA, parseSubmission, portalRpc, downloadJson, tokenPattern } from "@/lib/ai-collaboration";
export const Route=createFileRoute("/colaborar-ia")({
 head:()=>({meta:[{title:"Colaboração com IA | Caderno"},{name:"robots",content:"noindex,nofollow"},{name:"referrer",content:"no-referrer"}]}),
 component:PortalIA,
});
export function PortalIA(){
 const [imagePage,setImagePage]=useState<QuestaoIA[]|null>(null),[imageProgress,setImageProgress]=useState("");
 const imageRequest=useRef<AbortController|null>(null);
 useEffect(()=>()=>imageRequest.current?.abort(),[]);
 const [token,setToken]=useState("");const [access,setAccess]=useState<AcessoIA|null>(null);
 const [history,setHistory]=useState<(string|null)[]>([null]),[revision,setRevision]=useState(0);
 const activeToken=useRef("");
 const cursor=history[history.length-1]??null;
 const [content,setContent]=useState("");const [busy,setBusy]=useState(false);const [err,setErr]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{
   const raw=window.location.hash.replace(/^#/,"");
   if(tokenPattern.test(raw)){activeToken.current=raw;setToken(raw);window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);}
 },[]);
 useEffect(()=>{
   if(!tokenPattern.test(token)){setAccess(null);setImagePage(null);setBusy(false);return;}
   const controller=new AbortController();setBusy(true);setErr("");
   void portalRpc<AcessoIA>("ai_collab_read_page",token,{p_after:cursor,p_limit:PAGE_SIZE},controller.signal).then(v=>{if(!controller.signal.aborted)setAccess(v);}).catch(e=>{if(!controller.signal.aborted){setAccess(null);setErr(e instanceof Error?e.message:"Falha no acesso.");}}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
   return ()=>controller.abort();
 },[token,cursor,revision]);
 useEffect(()=>{
   if(!access)return;
   const remaining=Date.parse(access.expires_at)-Date.now();
   if(remaining<=0){imageRequest.current?.abort();setImagePage(null);setAccess(null);activeToken.current="";setToken("");setHistory([null]);setContent("");setErr("Este acesso expirou.");return;}
   const timeout=setTimeout(()=>{imageRequest.current?.abort();setImagePage(null);setAccess(null);activeToken.current="";setToken("");setHistory([null]);setContent("");setErr("Este acesso expirou.");},remaining);
   return ()=>clearTimeout(timeout);
 },[access]);
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setNotice("Copiado.");}catch{setNotice("Selecione e copie o texto manualmente.");}}
 async function materializePage(){
   if(!access)return null;
   if(imagePage)return imagePage;
   if(!access.questions.some(q=>(q.imagens_count??0)>0))return access.questions;
   const controller=new AbortController();imageRequest.current=controller;
   const questions=access.questions;const total=questions.reduce((sum,q)=>sum+(q.imagens_count??0),0);
   setBusy(true);setErr("");setNotice("");setImageProgress("Carregando 0 de "+total+" imagens...");
   try{
     const out:QuestaoIA[]=[];let completed=0;
     for(const q of questions){
       const images:string[]=[];
       for(let i=1;i<=(q.imagens_count??0);i++){
         const data=await portalRpc<{imagem:string;indice:number}>("ai_collab_image",token,{p_id:q.id,p_index:i},controller.signal);
         if(data.indice!==i||typeof data.imagem!=="string"||!(/^(data:image\/[^;,]+;base64,|https:\/\/)/i.test(data.imagem)))throw new Error("Imagem inválida. Recarregue a página.");
         images.push(data.imagem);completed++;if(controller.signal.aborted||activeToken.current!==token)return null;setImageProgress("Carregando "+completed+" de "+total+" imagens...");
       }
       out.push({...q,imagens:images});
     }
     if(controller.signal.aborted||activeToken.current!==token)return null;
     setImagePage(out);setImageProgress("");return out;
   }catch(e){if(!controller.signal.aborted&&activeToken.current===token)setErr(e instanceof Error?e.message:"Falha ao carregar imagens.");return null;}
   finally{if(imageRequest.current===controller){imageRequest.current=null;setBusy(false);setImageProgress("");}}
 }
 async function exportQuestions(mode:"download"|"copy"|"preview"){
   const questions=await materializePage();if(!questions||activeToken.current!==token)return;
   if(mode==="download")downloadJson("questoes-caderno-ia.json",questions);
   else if(mode==="copy"){try{await navigator.clipboard.writeText(JSON.stringify(questions,null,2));setNotice("Copiado.");}catch{setNotice("Não foi possível copiar. Use Baixar questões JSON.");}}
   else setNotice("Imagens carregadas para visualização e exportação.");
 }

 async function submit(){
   setErr("");setNotice("");setBusy(true);
   try{
     const items=parseSubmission(content);
     if(!access||!items.every(item=>access.questions.some(q=>q.id.toLowerCase()===item.id.toLowerCase())))throw new Error("Envie somente IDs da página exibida. Use Recarregar para consultar as questões pendentes.");
     const v=await portalRpc<{applied:number;already_applied:number}>("ai_collab_submit",token,items);
     if(activeToken.current!==token)return;
     setNotice(v.applied+" comentários gravados; "+v.already_applied+" já processados. Propostas de gabarito aguardam decisão administrativa.");
     setContent("");
     setImagePage(null);setAccess(null);setHistory([null]);setRevision(v=>v+1);
   }catch(e){if(activeToken.current===token)setErr(e instanceof Error?e.message:"Falha no envio.");}finally{if(activeToken.current===token)setBusy(false);}
 }
 function navigate(next:(string|null)[]){
   if(busy)return;
   if(content.trim()&&!window.confirm("Descartar o JSON ainda não enviado e trocar de página?"))return;
   setContent("");setNotice("");setImagePage(null);setAccess(null);setHistory(next);setRevision(v=>v+1);
 }
 function reload(){
   if(busy)return;
   if(content.trim()&&!window.confirm("Descartar o JSON ainda não enviado e recarregar as questões pendentes?"))return;
   setContent("");setImagePage(null);setAccess(null);setHistory([null]);setRevision(v=>v+1);
 }
 return <main className="mx-auto max-w-4xl min-h-screen p-4 sm:p-8 space-y-5">
   <header className="flex items-center gap-3"><img src="/editorial/icone-marca.webp" alt="Caderno" className="size-12 rounded-xl"/><div><div className="text-xs uppercase tracking-widest text-muted-foreground">Caderno · acesso temporário</div><h1 className="page-title">Colaboração com IA</h1></div><ShieldCheck className="ml-auto text-primary" aria-hidden="true"/></header>
   {!access&&<section className="paper-card p-5 space-y-3"><h2 className="font-semibold">Acesso ao lote</h2><p className="text-sm text-muted-foreground">Abra o link fornecido pelo administrador ou informe seu código temporário. Não é necessário entrar na sua conta.</p><label className="block text-sm" htmlFor="ia-token">Código de acesso</label><input id="ia-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={e=>{const value=e.target.value.trim();activeToken.current=value;setToken(value);setImagePage(null);setHistory([null]);setContent("");setNotice("");}} className="w-full rounded-md border bg-background p-3" placeholder="Código de 64 caracteres"/>{busy&&<p role="status">Verificando acesso...</p>}{tokenPattern.test(token)&&!busy&&<button className="chip" onClick={reload}><RefreshCw size={16}/> Recarregar</button>}</section>}
   {err&&<p role="alert" className="paper-card border-destructive p-4 text-destructive">{err}</p>}
   {notice&&<p role="status" className="paper-card p-4 flex gap-2"><CheckCircle2 className="size-5 text-green-600 shrink-0"/>{notice}</p>}
   {access&&<>
     <section className="paper-card p-5 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-lg font-semibold">{access.label}</h2><p className="text-sm text-muted-foreground">{access.area} · {access.remaining.toLocaleString("pt-BR")} questões pendentes</p></div><span className="chip">Expira: {new Date(access.expires_at).toLocaleString("pt-BR")}</span></div><p className="text-sm">Este acesso permite escrever ou revisar comentários de questões de todos os tipos, com ou sem imagens, e propor gabaritos ausentes ou incorretos. Não permite editar enunciados, alternativas, dados de usuários ou aplicar gabaritos automaticamente.</p>
       <div className="flex flex-wrap items-center gap-2">
         <span className="text-sm font-medium">Página {history.length} · {access.questions.length} questões nesta página</span>
         <button className="chip" disabled={busy||history.length===1} onClick={()=>navigate(history.slice(0,-1))}><ChevronLeft size={16}/> Anterior</button>
         <button className="chip" disabled={busy||!access.next_cursor} onClick={()=>navigate([...history,access.next_cursor])}>Próxima <ChevronRight size={16}/></button>
         <button className="chip" disabled={busy} onClick={reload}><RefreshCw size={16}/> Recarregar pendentes</button>
       </div>
       {access.remaining===0&&<p className="text-sm text-emerald-600 font-medium">Todas as questões deste acesso foram processadas.</p>}
       <div className="flex flex-wrap gap-2"><button className="chip" onClick={()=>void exportQuestions("download")} disabled={busy||!access.questions.length}><Download size={16}/> Baixar questões JSON</button><button className="chip" onClick={()=>void exportQuestions("copy")} disabled={busy||!access.questions.length}><Copy size={16}/> Copiar questões</button><button className="chip" onClick={()=>void copy(INSTRUCOES_IA)}><Copy size={16}/> Copiar instruções</button></div>
       {imageProgress&&<p role="status" className="text-sm text-muted-foreground">{imageProgress}</p>}
       {access.questions.some(q=>(q.imagens_count??0)>0)&&<div className="space-y-2">
         <p className="text-sm text-muted-foreground">Esta página contém questões com imagens. Elas serão incluídas no JSON ao baixar ou copiar; também podem ser visualizadas abaixo.</p>
         <button className="chip" disabled={busy||!!imagePage} onClick={()=>void exportQuestions("preview")}>Carregar e visualizar imagens</button>
         {imagePage&&imagePage.filter(q=>q.imagens?.length).map(q=><details key={q.id} className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">{q.assunto} · {q.enunciado.slice(0,100)}</summary><div className="grid gap-3 mt-3">{q.imagens?.map((src,i)=><img key={i} loading="lazy" className="max-w-full max-h-96 object-contain mx-auto" src={src} alt={"Imagem "+(i+1)+" da questão"}/>)}</div></details>)}
       </div>}
       <details><summary className="cursor-pointer text-sm font-medium">Instruções de transcrição e revisão</summary><p className="text-sm whitespace-pre-wrap mt-3">{INSTRUCOES_IA}</p></details>
       <details><summary className="cursor-pointer text-sm font-medium">Visualizar JSON da página</summary><pre className="text-xs mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(access.questions,null,2)}</pre></details>
     </section>
     <section className="paper-card p-5 space-y-3"><h2 className="font-semibold">Enviar comentários</h2><p className="text-sm text-muted-foreground">Cole ou carregue o JSON da página exibida. Cada envio de até 50 questões (1,1 MB) é validado integralmente antes da gravação. Após enviar, a primeira página ainda pendente aparece novamente.</p>
       <label className="chip cursor-pointer inline-flex"><Upload size={16}/> Selecionar arquivo JSON<input type="file" accept=".json,application/json" className="sr-only" onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;if(f.size>MAX_BATCH_BYTES){setErr("Arquivo muito grande.");return;}setContent(await f.text());setErr("");}}/></label>
       <textarea aria-label="Comentários em JSON" className="w-full min-h-48 border rounded-md bg-background p-3 font-mono text-xs" value={content} onChange={e=>setContent(e.target.value)} placeholder='[{"id":"…","explicacao":"…"}]'/>
       <button disabled={!content.trim()||busy||!access.questions.length} className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50" onClick={()=>void submit()}>{busy?"Processando…":"Validar e enviar comentários"}</button>
     </section>
     <button disabled={busy} onClick={()=>{activeToken.current="";setToken("");setImagePage(null);setAccess(null);setHistory([null]);setContent("");setErr("");setNotice("");}} className="underline text-sm text-muted-foreground">Encerrar acesso neste navegador</button>
   </>}
 </main>;
}
