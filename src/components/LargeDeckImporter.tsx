
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, CircleAlert, Download, Eye, FileArchive, FolderOpen, Layers3, Loader2, Pause, ShieldCheck, Sparkles, Upload, X } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/store";
import { StudyMaterialLinkFields } from "./StudyMaterialLinkFields";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { MATERIAL_LINK_REQUIRED, UNDECIDED, UNLINKED, resolveMaterialLink, type MaterialLink } from "@/lib/study-material-link";
import { refreshFlashcards, type Deck } from "@/lib/flashcards";
import { openLargeImport, type LargeImportReader } from "@/lib/large-import-reader";
import { persistLargeDeckBatch, readImportJob, saveImportJob, type ImportJob } from "@/lib/large-flashcard-import";
import type { LargeImportBatch } from "@/lib/anki-large";
import { makeAnkiTaxonomyClassifier } from "@/lib/anki-taxonomy";
import { trackWebWrite } from "@/lib/web-release";

type Pending={start:number;batch:LargeImportBatch};
type ReadAhead={next:IteratorResult<LargeImportBatch>}|{error:unknown};

export function LargeDeckImporter({file,decks,defaultDeckId,onClose}:{
  file:File;decks:Deck[];defaultDeckId?:string;onClose:()=>void;
}){
  const owner=useSession().session?.user.id??"";
  const catalog=useStudyMaterialCatalog();
  const client=useQueryClient();
  const [info,setInfo]=useState<Pick<LargeImportReader,"total"|"deck"|"fingerprint">|null>(null);
  const [sample,setSample]=useState<{front:string;back:string;tags:string[];deck:string}[]>([]);
  const isAnki=/\.apkg$/i.test(file.name);
  const [auto,setAuto]=useState(isAnki);
  const classifier=useMemo(()=>catalog.taxonomy?makeAnkiTaxonomyClassifier(catalog.taxonomy):undefined,[catalog.taxonomy]);
  const [job,setJob]=useState<ImportJob|null>(null);
  const [destination,setDestination]=useState(defaultDeckId??"subdecks");
  const [link,setLink]=useState<MaterialLink>(UNDECIDED);
  const [accept,setAccept]=useState(false);
  const [busy,setBusy]=useState(false);
  const [pausing,setPausing]=useState(false);
  const [readProgress,setReadProgress]=useState(0);
  const [error,setError]=useState("");
  const [opening,setOpening]=useState(true);
  const [readerFailed,setReaderFailed]=useState(false);
  const reader=useRef<LargeImportReader|null>(null);
  const pending=useRef<Pending|null>(null);
  // One prefetched batch at most, retained on pause or uncertain writes.
  const readAhead=useRef<Promise<ReadAhead>|null>(null);
  const offset=useRef(0);
  const running=useRef(false);
  const pause=useRef(false);
  const controller=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  const checkpoint=useRef<ImportJob|null>(null);
  const resolvedLink=resolveMaterialLink(link,catalog.facets,catalog.taxonomy);

  useEffect(()=>{
    mounted.current=true;
    let active=true;
    const preparation=new AbortController();
    setOpening(true);setError("");setReaderFailed(false);setInfo(null);setSample([]);setJob(null);setReadProgress(0);
    reader.current=null;pending.current=null;readAhead.current=null;offset.current=0;checkpoint.current=null;
    async function prepare(){
      if(!owner)throw Error("Entre na sua conta para importar.");
      const opened=await openLargeImport(file,preparation.signal);
      if(!active){opened.close();return;}
      reader.current=opened;
      setInfo({total:opened.total,deck:opened.deck,fingerprint:opened.fingerprint});
      const saved=readImportJob(owner,opened.fingerprint);
      if(saved){
        checkpoint.current=saved;setJob(saved);setDestination(saved.destination);setLink(saved.link);setAuto(saved.classification?.mode==="auto");
      }
      if(saved?.finished)return;
      const first=await opened.next();
      if(!active)return;
      if(first.done)throw Error("O pacote não contém cartões.");
      if(first.value.processed<1||first.value.processed>opened.total)throw Error("Lote inválido.");
      offset.current=first.value.processed;
      pending.current={start:0,batch:first.value};
      setSample(first.value.deck.cards.slice(0,5).map(({front,back,tags})=>({front,back,tags,deck:first.value.deck.deck})));
    }
    void prepare().catch(e=>{if(active){setError(e instanceof Error?e.message:"Falha ao preparar o arquivo.");setReaderFailed(true);}}).finally(()=>{if(active)setOpening(false);});
    return ()=>{
      active=false;preparation.abort();mounted.current=false;pause.current=true;controller.current?.abort();
      reader.current?.close();reader.current=null;
    };
  },[file,owner]);

  function save(next:ImportJob){
    checkpoint.current=next;setJob(next);
    try{saveImportJob(next);}
    catch{throw Error("Não foi possível guardar o ponto de retomada neste navegador. Selecione o mesmo arquivo para conferir novamente sem duplicar os cartões.");}
  }

  async function run(){
    if(running.current||!reader.current||!info||!owner||!accept||checkpoint.current?.finished)return;
    if(!checkpoint.current && isAnki&&auto&&!classifier){setError("Aguarde o catálogo canônico ou selecione vínculo manual.");return;}
    if(!checkpoint.current && !(isAnki&&auto)&& (destination==="subdecks"||isAnki)&&!resolvedLink){setError(MATERIAL_LINK_REQUIRED);return;}
    running.current=true;pause.current=false;setPausing(false);setBusy(true);setError("");
    const ac=new AbortController();controller.current=ac;
    const opened=reader.current;
    const preparedHierarchyDecks=new Map<string,string>();
    try{
      let current=checkpoint.current;
      if(!current){
        current={version:1,owner,fingerprint:info.fingerprint,destination,link:isAnki&&auto?UNLINKED:resolvedLink??UNDECIDED,
          processed:0,confirmed:0,skipped:0,reasons:{},finished:false,
          ...(isAnki?{classification:auto?{mode:"auto" as const,manifestHash:classifier!.manifestHash}:{mode:"manual" as const}}:{})};
        save(current);
      }
      if(current.owner!==owner||current.fingerprint!==info.fingerprint||current.processed>info.total)
        throw Error("O ponto de retomada não corresponde ao arquivo.");
      if(current.classification?.mode==="auto"&&classifier?.manifestHash!==current.classification.manifestHash)
        throw Error("O catálogo canônico mudou ou ainda não carregou. O ponto foi preservado; nenhuma classificação anterior será substituída.");
      while(!pause.current){
        ac.signal.throwIfAborted();
        if(!pending.current){
          const before=offset.current;
          let next:IteratorResult<LargeImportBatch>;
          try{
            const queued=readAhead.current;
            if(queued){
              readAhead.current=null;
              const result=await queued;
              if("error" in result)throw result.error;
              next=result.next;
            }else next=await opened.next();
          }catch(e){setReaderFailed(true);throw e;}
          if(next.done){
            if(current.processed!==info.total)throw Error("A contagem final não corresponde ao arquivo.");
            current={...current,finished:true};save(current);opened.close();break;
          }
          if(next.value.processed<=before||next.value.processed>info.total)throw Error("O leitor retornou um lote fora de ordem.");
          offset.current=next.value.processed;
          pending.current={start:before,batch:next.value};
        }
        const item=pending.current;
        setReadProgress(item.batch.processed);
        // On reload, re-read confirmed batches without writing; stable IDs also protect an uncertain commit.
        if(item.batch.processed<=current.processed){pending.current=null;continue;}
        if(item.start!==current.processed)throw Error("A versão do arquivo não corresponde ao ponto de retomada.");
        // Decode next while current persists; contain failures and retain on pause.
        if(!pause.current&&!readAhead.current&&item.batch.processed<info.total){
          readAhead.current=opened.next().then(next=>({next}),error=>({error}));
        }
        const count=await persistLargeDeckBatch(current,item.batch.deck,ac.signal,classifier,preparedHierarchyDecks);
        ac.signal.throwIfAborted();
        let classificationSummary:Partial<ImportJob>={};
        if(current.classification?.mode==="auto"&&classifier){
          const counts={...(current.classificationCounts??{subject:0,area:0,unlinked:0})};
          const review={...(current.review??{})};let reviewSize=Object.keys(review).length,overflow=current.reviewOverflow??0;
          for(const card of item.batch.deck.cards){
            const m=classifier.card(item.batch.deck.deck,card.tags);counts[m.kind]++;
            if(m.kind!=="subject"){
              const key=JSON.stringify([item.batch.deck.deck,m.link.area,m.link.subject]);
              if(review[key])review[key]={...review[key],count:review[key].count+1};
              else if(reviewSize<2000){review[key]={...m.link,count:1};reviewSize++;}else overflow++;
            }
          }
          classificationSummary={classificationCounts:counts,review,reviewOverflow:overflow};
        }
        current={...current,...classificationSummary,processed:item.batch.processed,confirmed:current.confirmed+count,
          skipped:item.batch.skipped,reasons:item.batch.reasons,finished:false};
        // Only move the checkpoint after the complete batch has been read back from the server.
        save(current);pending.current=null;
      }
    }catch(e){
      if(!ac.signal.aborted&&mounted.current)setError(e instanceof Error?e.message:"Falha na importação.");
    }finally{
      running.current=false;controller.current=null;
      if(mounted.current){
        setBusy(false);setPausing(false);
        void refreshFlashcards().catch(()=>{});
        void client.invalidateQueries({queryKey:["flashcard-deck-options",owner]});
      }
    }
  }
  function start(){const task=run();trackWebWrite(task);void task;}
  const completed=job?.processed??0;
  const pct=info?Math.min(100,Math.floor(completed*100/info.total)):0;
  const fixed=!!job;
  const autoEffective=fixed?job?.classification?.mode==="auto":isAnki&&auto;
  const autoUnavailable=autoEffective&&(!classifier||(fixed&&classifier.manifestHash!==job?.classification?.manifestHash));
  const reviewCount=(job?.classificationCounts?.area??0)+(job?.classificationCounts?.unlinked??0);
  function downloadReview(){
    if(!job?.review)return;
    const escape=(value:string)=>'"'+(/^\s*[=+\-@]/.test(value)?"\'"+value:value).replace(/"/g,'""')+'"';
    const lines=['"Subbaralho","Área","Assunto","Cartões para revisar"'];
    for(const [key,item] of Object.entries(job.review)){
      const [name]=JSON.parse(key) as string[];lines.push([escape(name??""),escape(item.area),escape(item.subject),String(item.count)].join(","));
    }
    const url=URL.createObjectURL(new Blob(["\uFEFF"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="vinculos-anki-revisar.csv";a.click();URL.revokeObjectURL(url);
  }

  const number=(value:number)=>value.toLocaleString("pt-BR");
  const ignored=Math.max(0,completed-(job?.confirmed??0));
  const ready=!opening&&!readerFailed&&!job?.finished;
  const total=info?.total??0;
  return (
    <section className="paper-card min-w-0 overflow-hidden" aria-label="Importação de arquivo grande">
      <header className="flex items-start justify-between gap-4 border-b border-border px-4 py-5 sm:px-7 sm:py-6">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-primary-text/20 bg-brand-wine text-primary-text sm:size-14">
            <FileArchive className="size-6" aria-hidden="true"/>
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary-text">Flashcards · {isAnki?"Anki":"Arquivo ZIP"}</p>
            <h2 className="font-display text-xl font-semibold leading-tight sm:text-2xl">Importação em lotes</h2>
            <p className="mt-1 break-all text-sm text-muted-foreground">{file.name} <span className="whitespace-nowrap">· {(file.size/1024/1024).toFixed(1)} MB</span></p>
          </div>
        </div>
        <button type="button" className="chip inline-flex shrink-0 items-center gap-1.5" onClick={onClose} disabled={busy}><X className="size-4" aria-hidden="true"/> Fechar</button>
      </header>
      <div className="space-y-5 px-4 py-5 sm:px-7 sm:py-6">
        {opening&&<div role="status" className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-5 shrink-0 animate-spin text-primary-text motion-reduce:animate-none" aria-hidden="true"/>Conferindo o diretório, o banco e os primeiros cartões. Nenhum dado foi salvo.
        </div>}
        {info&&<>
          <div className="rounded-2xl border border-border bg-background/40 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Progresso da importação</h3>
                <p className="text-xs text-muted-foreground">{job?.finished?"Importação finalizada":busy?"Enviando e conferindo lotes":fixed?"Ponto de retomada salvo":"Pronto para configurar a importação"}</p>
              </div>
              <span className="rounded-full bg-brand-wine px-3 py-1 text-sm font-semibold tabular-nums text-primary-text">{pct}%</span>
            </div>
            <Progress className="my-4 h-2.5 bg-muted [&>div]:motion-reduce:transition-none" value={total>0?completed*100/total:0} aria-label="Progresso de importação"/>
            <div className="grid grid-cols-3 divide-x divide-border text-left">
              <div className="min-w-0 pr-2 sm:pr-4"><p className="text-lg font-semibold tabular-nums sm:text-2xl">{number(completed)}<span className="text-xs font-normal text-muted-foreground sm:text-sm"> / {number(total)}</span></p><p className="text-xs text-muted-foreground">Processados</p></div>
              <div className="min-w-0 px-2 sm:px-4"><p className="text-lg font-semibold tabular-nums text-success sm:text-2xl">{number(job?.confirmed??0)}</p><p className="text-xs text-muted-foreground">Confirmados</p></div>
              <div className="min-w-0 pl-2 sm:pl-4"><p className="text-lg font-semibold tabular-nums sm:text-2xl">{number(ignored)}</p><p className="text-xs text-muted-foreground">Ignorados ou duplicados</p></div>
            </div>
            {busy&&readProgress<completed&&<p role="status" className="mt-3 text-xs text-muted-foreground">Relendo até o último lote confirmado.</p>}
          </div>
          {ready&&<>
            {!fixed?<div className="grid min-w-0 gap-5 lg:grid-cols-2">
              <div className="min-w-0 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><FolderOpen className="size-4 text-primary-text" aria-hidden="true"/> Destino dos cartões</h3>
                <label className="block space-y-1.5 text-sm text-muted-foreground"><span>Destino</span>
                  <select className="field w-full" value={destination} onChange={e=>setDestination(e.target.value)} disabled={busy}>
                    <option value="subdecks">{isAnki?"Criar baralhos mantendo a hierarquia original":"Criar baralhos mantendo os nomes originais"}</option>
                    {decks.map(d=><option key={d.id} value={d.id}>Adicionar a: {d.name}</option>)}
                  </select>
                </label>
                {isAnki&&<div className={`rounded-xl border p-3 transition-colors motion-reduce:transition-none ${auto?"border-primary-text/30 bg-brand-wine/35":"border-border bg-background/30"}`}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                    <input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)} disabled={busy} className="mt-1 size-5 shrink-0 cursor-pointer accent-primary"/>
                    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 font-semibold"><Sparkles className="size-4 text-primary-text" aria-hidden="true"/>Classificação automática</span><span className="mt-1 block leading-relaxed">Identificar áreas e assuntos automaticamente pela pasta e pelas tags</span></span>
                  </label>
                  <p className="ml-8 mt-1 text-xs leading-relaxed text-muted-foreground">{auto?(classifier?"Somente áreas e assuntos canônicos existentes. Casos ambíguos ficam sem assunto ou sem vínculo para revisão.":"Aguardando a taxonomia canônica do Caderno."):"Escolha um vínculo comum para os cartões importados."}</p>
                </div>}
                {!autoEffective&&(destination==="subdecks"||isAnki)&&<StudyMaterialLinkFields value={link} onChange={setLink} catalog={catalog} disabled={busy}/>}
              </div>
              <div className="min-w-0 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><Eye className="size-4 text-primary-text" aria-hidden="true"/> Conferência dos cartões</h3>
                {sample.length>0?<details className="group rounded-xl border border-border bg-background/30">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl p-3 text-sm transition-colors hover:bg-muted/40 motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-primary-text"><Layers3 className="size-5" aria-hidden="true"/></span>
                    <span className="min-w-0 flex-1"><span className="block font-medium">Prévia dos primeiros cartões compatíveis</span><span className="mt-0.5 block text-xs text-muted-foreground">{sample.length} {sample.length===1?"cartão de exemplo":"cartões de exemplo"}</span></span>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true"/>
                  </summary>
                  <ul className="space-y-2 border-t border-border p-3 text-sm">{sample.map((c,i)=><li key={i} className="rounded-lg bg-muted/60 p-3">
                    <p className="mb-1 text-xs font-semibold text-muted-foreground">Cartão {i+1}</p>
                    <p className="line-clamp-2 break-words font-medium">{c.front||"Cartão com imagem na frente"}</p>
                    <p className="mt-1 line-clamp-2 break-words text-muted-foreground">{c.back||"Cartão com imagem no verso"}</p>
                    {autoEffective&&classifier&&<p className="mt-2 break-words text-xs text-primary-text">{classifier.card(c.deck,c.tags).link.area} · {classifier.card(c.deck,c.tags).link.subject}</p>}
                  </li>)}</ul>
                </details>:<p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">Nenhum cartão compatível disponível na amostra inicial.</p>}
                <p className="flex gap-2 rounded-xl border border-border bg-background/30 p-3 text-xs leading-relaxed text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-primary-text" aria-hidden="true"/><span>A prévia mostra apenas a amostra inicial. Os totais e vínculos serão atualizados durante a importação.</span></p>
              </div>
            </div>:<div className="flex gap-3 rounded-xl border border-border bg-background/30 p-4 text-sm text-muted-foreground"><ShieldCheck className="size-5 shrink-0 text-primary-text" aria-hidden="true"/><p>Destino e vínculo preservados do ponto de retomada. Os lotes confirmados não serão enviados novamente.</p></div>}
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/30 p-3 text-sm">
              <input type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)} disabled={busy} className="mt-1 size-5 shrink-0 cursor-pointer accent-primary"/>
              <span><span className="font-semibold">Importar os cartões compatíveis.</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Formatos interativos, áudio e mídias incompatíveis serão contabilizados separadamente, sem alterar o arquivo original.</span></span>
            </label>
          </>}
          {autoUnavailable&&!opening&&<div role="status" className="space-y-2 rounded-xl border border-warning/25 bg-warning-soft p-3 text-sm text-warning"><p>A classificação automática aguarda o catálogo canônico compatível.</p>{fixed&&classifier&&job?.classification?.mode==="auto"&&<button type="button" className="chip" disabled={busy} onClick={()=>{try{const current=checkpoint.current;if(!current)return;save({...current,classification:{mode:"auto",manifestHash:classifier.manifestHash}});setError("");}catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar o catálogo.");}}}>Usar catálogo atualizado nos próximos lotes (preservar já salvos)</button>}</div>}
          {!!job?.classificationCounts&&<div className="space-y-3 rounded-xl border border-border p-4 text-sm">
            <h3 className="font-semibold">Vínculos com a Área de Estudo</h3>
            <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">{[["Com assunto",job.classificationCounts.subject],["Somente área",job.classificationCounts.area],["Sem vínculo",job.classificationCounts.unlinked]].map(([label,count])=><div key={label} className="min-w-0 rounded-lg bg-muted/50 p-2"><p className="text-lg font-semibold tabular-nums text-foreground">{number(Number(count))}</p>{label}</div>)}</div>
            {reviewCount>0&&<button type="button" className="chip inline-flex items-center gap-2" onClick={downloadReview}><Download className="size-4" aria-hidden="true"/> Baixar lista de vínculos para revisar</button>}
            {!!job.reviewOverflow&&<p className="text-xs text-muted-foreground">{job.reviewOverflow} cartões adicionais sem grupo listado.</p>}
          </div>}
          {!!job?.finished&&<p role="status" className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-soft p-4 font-medium text-success"><CheckCircle2 className="size-5 shrink-0" aria-hidden="true"/>Importação concluída. {number(job.confirmed)} cartões confirmados.</p>}
          {!!job&&Object.keys(job.reasons).length>0&&<details className="group rounded-xl border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Motivos de cartões ignorados</summary><ul className="mt-2 space-y-1 text-sm text-muted-foreground">{Object.entries(job.reasons).map(([reason,count])=><li key={reason}>{number(count)} · {reason}</li>)}</ul></details>}
        </>}
        {error&&<p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive-soft p-3 text-sm text-destructive"><CircleAlert className="size-5 shrink-0" aria-hidden="true"/><span>{error}{readerFailed?" Feche e selecione novamente o arquivo para retomar.":""}</span></p>}
      </div>
      <footer className="flex flex-col gap-3 border-t border-border bg-background/25 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <p className="flex max-w-lg items-start gap-2 text-xs leading-relaxed text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-primary-text" aria-hidden="true"/><span>O arquivo é lido localmente e enviado em lotes. Para retomar após fechar a página, selecione o mesmo arquivo nesta conta. Não há envio antes da confirmação.</span></p>
        {info&&ready&&<div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {busy&&<button type="button" className="chip inline-flex items-center justify-center gap-2" disabled={pausing} onClick={()=>{pause.current=true;setPausing(true);}}><Pause className="size-4" aria-hidden="true"/>{pausing?"Pausando após este lote.":"Pausar"}</button>}
          <button type="button" className="btn-primary min-h-12 justify-center whitespace-normal text-sm" disabled={busy||!accept||autoUnavailable||(!fixed&&!autoEffective&&(destination==="subdecks"||isAnki)&&!resolvedLink)} onClick={start}>{busy?<Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true"/>:<Upload className="size-4" aria-hidden="true"/>}{busy?"Importando.":fixed?"Retomar importação":"Confirmar importação em lotes"}</button>
        </div>}
      </footer>
    </section>
  );
}
