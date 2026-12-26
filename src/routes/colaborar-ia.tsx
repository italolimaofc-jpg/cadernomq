import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ShieldCheck, Download, Copy, Upload, CheckCircle2 } from "lucide-react";
import { INSTRUCOES_IA, MAX_BATCH_BYTES, type AcessoIA, parseSubmission, portalRpc, downloadJson, tokenPattern } from "@/lib/ai-collaboration";
export const Route=createFileRoute("/colaborar-ia")({
 head:()=>({meta:[{title:"Colaboração com IA | Caderno"},{name:"robots",content:"noindex,nofollow"},{name:"referrer",content:"no-referrer"}]}),
 component:PortalIA,
});
export function PortalIA(){
 const [token,setToken]=useState("");const [access,setAccess]=useState<AcessoIA|null>(null);
 const [content,setContent]=useState("");const [busy,setBusy]=useState(false);const [err,setErr]=useState("");const [notice,setNotice]=useState("");
 useEffect(()=>{
   const raw=window.location.hash.replace(/^#/,"");
   if(tokenPattern.test(raw)){setToken(raw);window.history.replaceState(window.history.state,"",window.location.pathname+window.location.search);}
 },[]);
 useEffect(()=>{
   if(!tokenPattern.test(token)){setAccess(null);setBusy(false);return;}
   const controller=new AbortController();setBusy(true);setErr("");
   void portalRpc<AcessoIA>("ai_collab_read",token,undefined,controller.signal).then(v=>{if(!controller.signal.aborted)setAccess(v);}).catch(e=>{if(!controller.signal.aborted){setAccess(null);setErr(e instanceof Error?e.message:"Falha no acesso.");}}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
   return ()=>controller.abort();
 },[token]);
 useEffect(()=>{
   if(!access)return;
   const remaining=Date.parse(access.expires_at)-Date.now();
   if(remaining<=0){setAccess(null);setToken("");setErr("Este acesso expirou.");return;}
   const timeout=setTimeout(()=>{setAccess(null);setToken("");setErr("Este acesso expirou.");},remaining);
   return ()=>clearTimeout(timeout);
 },[access]);
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setNotice("Copiado.");}catch{setNotice("Selecione e copie o texto manualmente.");}}
 async function submit(){
   setErr("");setNotice("");setBusy(true);
   try{
     const items=parseSubmission(content);
     const v=await portalRpc<{applied:number;already_applied:number}>("ai_collab_submit",token,items);
     setNotice(v.applied+" comentários gravados; "+v.already_applied+" já processados. Propostas de gabarito aguardam decisão administrativa.");
     setContent("");
     const updated=await portalRpc<AcessoIA>("ai_collab_read",token);
     setAccess(updated);
   }catch(e){setErr(e instanceof Error?e.message:"Falha no envio.");}finally{setBusy(false);}
 }
 return <main className="mx-auto max-w-4xl min-h-screen p-4 sm:p-8 space-y-5">
   <header className="flex items-center gap-3"><img src="/editorial/icone-marca.webp" alt="Caderno" className="size-12 rounded-xl"/><div><div className="text-xs uppercase tracking-widest text-muted-foreground">Caderno · acesso temporário</div><h1 className="page-title">Colaboração com IA</h1></div><ShieldCheck className="ml-auto text-primary" aria-hidden="true"/></header>
   {!access&&<section className="paper-card p-5 space-y-3"><h2 className="font-semibold">Acesso ao lote</h2><p className="text-sm text-muted-foreground">Abra o link fornecido pelo administrador ou informe seu código temporário. Não é necessário entrar na sua conta.</p><label className="block text-sm" htmlFor="ia-token">Código de acesso</label><input id="ia-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={e=>setToken(e.target.value.trim())} className="w-full rounded-md border bg-background p-3" placeholder="Código de 64 caracteres"/>{busy&&<p role="status">Verificando acesso...</p>}</section>}
   {err&&<p role="alert" className="paper-card border-destructive p-4 text-destructive">{err}</p>}
   {notice&&<p role="status" className="paper-card p-4 flex gap-2"><CheckCircle2 className="size-5 text-green-600 shrink-0"/>{notice}</p>}
   {access&&<>
     <section className="paper-card p-5 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-lg font-semibold">{access.label}</h2><p className="text-sm text-muted-foreground">{access.area} · {access.questions.length} questões disponíveis</p></div><span className="chip">Expira: {new Date(access.expires_at).toLocaleString("pt-BR")}</span></div><p className="text-sm">Este acesso permite apenas comentar as questões reservadas, sem alterar enunciados, alternativas, dados de usuários ou gabaritos automaticamente.</p>
       <div className="flex flex-wrap gap-2"><button className="chip" onClick={()=>downloadJson("questoes-caderno-ia.json",access.questions)} disabled={!access.questions.length}><Download size={16}/> Baixar questões JSON</button><button className="chip" onClick={()=>void copy(JSON.stringify(access.questions,null,2))} disabled={!access.questions.length}><Copy size={16}/> Copiar questões</button><button className="chip" onClick={()=>void copy(INSTRUCOES_IA)}><Copy size={16}/> Copiar instruções</button></div>
       <details><summary className="cursor-pointer text-sm font-medium">Instruções de transcrição e revisão</summary><p className="text-sm whitespace-pre-wrap mt-3">{INSTRUCOES_IA}</p></details>
       <details><summary className="cursor-pointer text-sm font-medium">Visualizar JSON do lote</summary><pre className="text-xs mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(access.questions,null,2)}</pre></details>
     </section>
     <section className="paper-card p-5 space-y-3"><h2 className="font-semibold">Enviar comentários</h2><p className="text-sm text-muted-foreground">Cole ou carregue o JSON produzido pela IA. O lote é validado integralmente antes da gravação.</p>
       <label className="chip cursor-pointer inline-flex"><Upload size={16}/> Selecionar arquivo JSON<input type="file" accept=".json,application/json" className="sr-only" onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;if(f.size>MAX_BATCH_BYTES){setErr("Arquivo muito grande.");return;}setContent(await f.text());setErr("");}}/></label>
       <textarea aria-label="Comentários em JSON" className="w-full min-h-48 border rounded-md bg-background p-3 font-mono text-xs" value={content} onChange={e=>setContent(e.target.value)} placeholder='[{"id":"…","explicacao":"…"}]'/>
       <button disabled={!content.trim()||busy} className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground disabled:opacity-50" onClick={()=>void submit()}>{busy?"Processando…":"Validar e enviar comentários"}</button>
     </section>
     <button onClick={()=>{setToken("");setAccess(null);setContent("");setErr("");setNotice("");}} className="underline text-sm text-muted-foreground">Encerrar acesso neste navegador</button>
   </>}
 </main>;
}
