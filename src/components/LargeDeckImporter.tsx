
import { useEffect, useMemo, useRef, useState } from "react";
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
    reader.current=null;pending.current=null;offset.current=0;checkpoint.current=null;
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
          try{next=await opened.next();}catch(e){setReaderFailed(true);throw e;}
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
        const count=await persistLargeDeckBatch(current,item.batch.deck,ac.signal,classifier);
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

  return <section className="paper-card space-y-4 p-4 sm:p-6" aria-label="Importação de arquivo grande">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-display text-2xl">Importação em lotes</h2>
        <p className="text-sm text-muted-foreground break-all">{file.name} · {(file.size/1024/1024).toFixed(1)} MB</p>
      </div>
      <button type="button" className="chip" onClick={onClose} disabled={busy}>Fechar</button>
    </div>
    {opening&&<p role="status">Conferindo o diretório, o banco e os primeiros cartões… Nenhum dado foi salvo.</p>}
    {info&&<>
      <div className="space-y-1">
        <p className="text-sm"><strong>{completed.toLocaleString("pt-BR")} / {info.total.toLocaleString("pt-BR")}</strong> processados · {(job?.confirmed??0).toLocaleString("pt-BR")} confirmados</p>
        <progress className="w-full" max={info.total} value={completed} aria-label="Progresso de importação"/>
        <p className="text-xs text-muted-foreground">{pct}% · {Math.max(0,completed-(job?.confirmed??0)).toLocaleString("pt-BR")} ignorados ou duplicados. {busy&&readProgress<completed?"Relendo até o último lote confirmado…":""}</p>
      </div>
      {!job?.finished&&!opening&&!readerFailed&&<>
        {isAnki&&!fixed&&<div className="space-y-2 rounded border border-border p-3 text-sm">
          <label className="flex items-start gap-2"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)} disabled={busy}/><span>Identificar áreas e assuntos automaticamente pela pasta e pelas tags</span></label>
          {auto?<p className="text-muted-foreground">{classifier?"Somente áreas e assuntos canônicos existentes. Casos ambíguos ficam sem assunto ou sem vínculo para revisão.":"Aguardando a taxonomia canônica do Caderno."}</p>:<p className="text-muted-foreground">Escolha um vínculo comum para os cartões importados.</p>}
        </div>}
        {sample.length>0&&!fixed&&<details className="rounded border border-border p-3"><summary>Prévia dos primeiros cartões compatíveis</summary>
          <ul className="space-y-2 mt-2 text-sm">{sample.map((c,i)=><li key={i} className="rounded bg-muted p-2"><p className="line-clamp-2 font-medium">{c.front||"Cartão com imagem na frente"}</p><p className="line-clamp-2 text-muted-foreground">{c.back||"Cartão com imagem no verso"}</p>{autoEffective&&classifier&&<p className="mt-1 text-xs text-primary-text">{classifier.card(c.deck,c.tags).link.area} · {classifier.card(c.deck,c.tags).link.subject}</p>}</li>)}</ul>
        </details>}
        {!fixed?<div className="space-y-3">
          <label className="block text-sm">Destino<select className="field w-full" value={destination} onChange={e=>setDestination(e.target.value)} disabled={busy}>
            <option value="subdecks">Criar baralhos mantendo os nomes originais</option>
            {decks.map(d=><option key={d.id} value={d.id}>Adicionar a: {d.name}</option>)}
          </select></label>
          {!autoEffective&&(destination==="subdecks"||isAnki)&&<StudyMaterialLinkFields value={link} onChange={setLink} catalog={catalog} disabled={busy}/>}
        </div>:<p className="text-sm text-muted-foreground">Destino e vínculo preservados do ponto de retomada. Os lotes confirmados não serão enviados novamente.</p>}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={accept} onChange={e=>setAccept(e.target.checked)} disabled={busy}/>
          <span>Importar os cartões compatíveis. Formatos interativos, áudio e mídias incompatíveis serão contabilizados separadamente, sem alterar o arquivo original.</span>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy||!accept||autoUnavailable||(!fixed&&!autoEffective&&(destination==="subdecks"||isAnki)&&!resolvedLink)} onClick={start}>{busy?"Importando…":fixed?"Retomar importação":"Confirmar importação em lotes"}</button>
          {busy&&<button type="button" className="chip" disabled={pausing} onClick={()=>{pause.current=true;setPausing(true);}}>{pausing?"Pausando após este lote…":"Pausar"}</button>}
        </div>
      </>}
      {autoUnavailable&&!opening&&<div role="status" className="space-y-2 text-sm text-muted-foreground"><p>A classificação automática aguarda o catálogo canônico compatível.</p>{fixed&&classifier&&job?.classification?.mode==="auto"&&<button type="button" className="chip" disabled={busy} onClick={()=>{try{const current=checkpoint.current;if(!current)return;save({...current,classification:{mode:"auto",manifestHash:classifier.manifestHash}});setError("");}catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar o catálogo.");}}}>Usar catálogo atualizado nos próximos lotes (preservar já salvos)</button>}</div>}
      {!!job?.classificationCounts&&<div className="rounded border border-border p-3 space-y-2 text-sm">
        <p><strong>{job.classificationCounts.subject.toLocaleString("pt-BR")}</strong> com assunto · {job.classificationCounts.area.toLocaleString("pt-BR")} somente área · {job.classificationCounts.unlinked.toLocaleString("pt-BR")} sem vínculo</p>
        {reviewCount>0&&<button type="button" className="chip" onClick={downloadReview}>Baixar lista de vínculos para revisar</button>}
        {!!job.reviewOverflow&&<p className="text-xs text-muted-foreground">{job.reviewOverflow} cartões adicionais sem grupo listado.</p>}
      </div>}
      {!!job?.finished&&<p role="status" className="text-primary-text font-medium">Importação concluída. {job.confirmed.toLocaleString("pt-BR")} cartões confirmados.</p>}
      {!!job&&Object.keys(job.reasons).length>0&&<details className="rounded border border-border p-3"><summary>Motivos de cartões ignorados</summary><ul className="text-sm mt-2">{Object.entries(job.reasons).map(([reason,count])=><li key={reason}>{count.toLocaleString("pt-BR")} · {reason}</li>)}</ul></details>}
    </>}
    {error&&<p role="alert" className="status-panel">{error}{readerFailed?" Feche e selecione novamente o arquivo para retomar.":""}</p>}
    <p className="text-xs text-muted-foreground">O arquivo é lido localmente e enviado em lotes. Para retomar após fechar a página, selecione o mesmo arquivo nesta conta. Não há envio antes da confirmação.</p>
  </section>;
}
