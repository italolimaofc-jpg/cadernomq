import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Hash, Layers3, Plus, RotateCcw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { usePublicQuestionMeta } from "@/lib/public-bank";
import { modalityLabel, modalityTokens } from "@/lib/exam-taxonomy";
import { addChecklistTopics, addPlannedExam, addTopicToChecklist, PANEL_PLAN_EVENT, readPanelPlan, type PlannedExam } from "@/lib/exam-checklists";
import { emptyIncidenceScope, incidenceBankFilters, incidenceNumber as fmt, incidencePercent as pct, incidenceRetry, incidenceResultVersion, incidenceRowKey, incidenceVersionKey, loadIncidenceOptions, loadIncidenceRank, loadIncidenceSearchIndex, incidenceSearchText, loadIncidenceTags, loadIncidenceVersion, type IncidenceRow, type IncidenceScope } from "@/lib/public-incidence";
import { cn } from "@/lib/utils";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@/components/ui/dialog";

const SUMMARY_LIMIT=10, FULL_LIMIT=25, TAG_LIMIT=8;
const SORT=(a:string,b:string)=>a.localeCompare(b,"pt-BR");
function SelectField({label,value,onChange,options,placeholder,disabled=false}:{label:string;value:string;onChange:(v:string)=>void;options:{value:string;label:string}[];placeholder:string;disabled?:boolean}) {
  return <label className="min-w-0 space-y-1 text-xs font-medium text-muted-foreground"><span className="block uppercase tracking-wide">{label}</span><select className="field min-h-11 w-full min-w-0 text-sm text-foreground" value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}><option value="">{placeholder}</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
const choices=(values:string[])=>values.map(v=>({label:v,value:v}));
function Metric({icon:Icon,label,value}:{icon:typeof BookOpen;label:string;value:string}) {
  return <article className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-[var(--canvas-inset)] p-3 sm:p-4"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--brand-wine)] text-primary-text"><Icon size={19} aria-hidden="true"/></span><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><strong className="block break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</strong></div></article>;
}
function Pager({offset,limit,total,change,label}:{offset:number;limit:number;total:number;change:(n:number)=>void;label:string}) {
  return <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground" aria-label={label}><span>{fmt(offset+1)}–{fmt(Math.min(total,offset+limit))} de {fmt(total)}</span><div className="flex gap-1"><button type="button" className="study-toggle min-h-11" disabled={offset===0} onClick={()=>change(Math.max(0,offset-limit))} aria-label="Página anterior"><ChevronLeft size={16}/></button><button type="button" className="study-toggle min-h-11" disabled={offset+limit>=total} onClick={()=>change(offset+limit)} aria-label="Próxima página"><ChevronRight size={16}/></button></div></div>;
}
function ChecklistAction({owner,row,rows}:{owner:string;row:IncidenceRow;rows:IncidenceRow[]}) {
  const [exams,setExams]=useState<PlannedExam[]>([]);
  const [selected,setSelected]=useState("");
  const [topic,setTopic]=useState("");
  const [mode,setMode]=useState<"existing"|"new">("existing");
  const [open,setOpen]=useState(false);
  const [name,setName]=useState("");
  const [date,setDate]=useState("");
  const [error,setError]=useState("");
  const available=rows.some(r=>incidenceRowKey(r)===topic);
  function load() {
    return readPanelPlan(localStorage).exams.filter(e=>!e.owner||e.owner===owner).sort((a,b)=>b.date.localeCompare(a.date));
  }
  useEffect(()=>{
    if(!open)return;
    function refresh(){try{setExams(load());}catch{setError("Não foi possível ler suas provas neste aparelho.");}}
    window.addEventListener(PANEL_PLAN_EVENT,refresh);
    window.addEventListener("storage",refresh);
    return()=>{window.removeEventListener(PANEL_PLAN_EVENT,refresh);window.removeEventListener("storage",refresh);};
  },[open,owner]);
  function changeOpen(next:boolean) {
    if(next){
      setTopic(incidenceRowKey(row));setName("");setDate("");setError("");
      try{const list=load();setExams(list);setSelected(list[0]?.id??"");setMode(list.length?"existing":"new");}
      catch{setExams([]);setSelected("");setMode("new");setError("Não foi possível ler suas provas neste aparelho.");}
    }
    setOpen(next);
  }
  function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosen=rows.find(r=>incidenceRowKey(r)===topic);
    if(!chosen){setError("Escolha um assunto do painel.");return;}
    try {
      let id=selected;
      if(mode==="new"){
        // Validate the topic before creating the exam; if saving the item fails, retry with the newly created exam.
        addChecklistTopics([],chosen.subject,()=>crypto.randomUUID());
        id=addPlannedExam(owner,name,date);
        setSelected(id);setMode("existing");setExams(load());
      }
      if(!id)throw Error("Escolha uma prova.");
      const added=addTopicToChecklist(owner,id,chosen.subject);
      toast[added?"success":"info"](added?"Assunto adicionado ao checklist.":"Este assunto já está no checklist.");
      setOpen(false);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível adicionar o assunto.");}
  }
  const canSubmit=available&&(mode==="existing"?exams.some(e=>e.id===selected):!!name.trim()&&!!date);
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><button className="quiet-action inline-flex min-h-11 w-full items-center justify-center gap-2 text-sm" type="button"><Plus size={16}/> Checklist</button></DialogTrigger>
    <DialogContent className="min-w-0">
      <DialogHeader><DialogTitle>Adicionar ao checklist</DialogTitle><DialogDescription>Escolha um assunto deste ranking e a prova em que deseja estudá-lo.</DialogDescription></DialogHeader>
      <form onSubmit={submit} data-caderno-update-block={mode==="new"&&(name.trim()||date)?"":undefined} className="min-w-0 space-y-4">
        <label className="block min-w-0 space-y-1 text-sm font-medium">Assunto<select className="field min-h-11 w-full min-w-0" value={topic} onChange={e=>{setTopic(e.target.value);setError("");}} required><option value="">Selecione</option>{rows.map(r=><option key={incidenceRowKey(r)} value={incidenceRowKey(r)}>{r.subject} · {r.area}</option>)}</select></label>
        <div role="group" aria-label="Destino do assunto" className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-[var(--canvas-inset)] p-1">
          <button type="button" className="study-toggle min-h-11 text-sm" aria-pressed={mode==="existing"} disabled={!exams.length} onClick={()=>{setMode("existing");setError("");}}>Prova existente</button>
          <button type="button" className="study-toggle min-h-11 text-sm" aria-pressed={mode==="new"} onClick={()=>{setMode("new");setError("");}}>Nova prova</button>
        </div>
        {mode==="existing"?<label className="block min-w-0 space-y-1 text-sm font-medium">Prova<select className="field min-h-11 w-full min-w-0" value={selected} onChange={e=>{setSelected(e.target.value);setError("");}} required><option value="">Selecione</option>{exams.map(e=><option key={e.id} value={e.id}>{e.name} · {e.date.split("-").reverse().join("/")}</option>)}</select></label>:<div className="grid min-w-0 gap-3"><label className="block min-w-0 space-y-1 text-sm font-medium">Nome da prova<input className="field min-h-11 w-full" required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: P1 de Pediatria"/></label><label className="block min-w-0 space-y-1 text-sm font-medium">Data da prova<input className="field min-h-11 w-full" type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label></div>}
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><DialogClose asChild><button type="button" className="quiet-action min-h-11">Cancelar</button></DialogClose><button type="submit" className="btn-primary min-h-11" disabled={!canSubmit}>Adicionar assunto</button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
export default function ExamIncidencePanel({owner}:{owner:string}) {
  const queryClient=useQueryClient();
  const [mode,setMode]=useState<"all"|"exam">("all");
  const [scope,setScope]=useState<IncidenceScope>(emptyIncidenceScope);
  const [expanded,setExpanded]=useState(false),[offset,setOffset]=useState(0),[selection,setSelection]=useState(""),[tagOffset,setTagOffset]=useState(0),[selectedTag,setSelectedTag]=useState<string>();
  const [tagExpanded,setTagExpanded]=useState(false);
  const [subjectSearch,setSubjectSearch]=useState("");
  const [searchOffset,setSearchOffset]=useState(0);
  const searchTerm=incidenceSearchText(subjectSearch);
  const searching=expanded&&!!searchTerm;
  const activeScope=useMemo<IncidenceScope>(()=>mode==="exam"?scope:{...emptyIncidenceScope,area:scope.area,modality:scope.modality},[mode,scope]);
  const limit=expanded?FULL_LIMIT:SUMMARY_LIMIT;
  function changeScope(p:Partial<IncidenceScope>) {setSubjectSearch("");setSearchOffset(0);setScope(s=>({...s,...p}));setOffset(0);setSelection("");setTagOffset(0);setSelectedTag(undefined);setTagExpanded(false);}
  const meta=usePublicQuestionMeta();
  const areas=useMemo(()=>choices([...new Set((meta.data??[]).filter(m=>m.kind==="area").map(m=>m.value))].sort(SORT)),[meta.data]);
  const institutions=useMemo(()=>choices([...new Set((meta.data??[]).filter(m=>m.kind==="institution").map(m=>m.value))].sort(SORT)),[meta.data]);
  const version=useQuery({queryKey:incidenceVersionKey(owner),queryFn:({signal})=>loadIncidenceVersion(signal),enabled:!!owner,staleTime:30_000,refetchInterval:60_000,refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:false});
  const revision=version.data?`${version.data.geracao}/${version.data.revisao}`:"";
  const observedRevision=useRef("");
  const mismatchSeen=useRef("");
  const retryDelay=(failure:number)=>500*2**failure;
  const options=useQuery({queryKey:["incidence-options",owner,scope.institution,scope.year,scope.modality],queryFn:({signal})=>loadIncidenceOptions(scope,signal),enabled:!!revision&&mode==="exam"&&!!scope.institution,staleTime:5*60_000,retry:incidenceRetry,retryDelay,refetchOnWindowFocus:false});
  const modalities=(mode==="exam"&&scope.institution?(options.data?.modalities??[]):modalityTokens(meta.data??[])).map(v=>({value:v,label:modalityLabel(v)}));
  const rank=useQuery({queryKey:["incidence-rank",owner,activeScope,offset,limit],queryFn:({signal})=>loadIncidenceRank(activeScope,offset,limit,signal),enabled:!!revision&&(mode==="all"||!!scope.institution),staleTime:5*60_000,retry:incidenceRetry,retryDelay,refetchOnWindowFocus:false});
  const searchIndex=useQuery({queryKey:["incidence-search-index",owner,activeScope,revision],queryFn:({signal})=>loadIncidenceSearchIndex(activeScope,signal),enabled:!!revision&&searching&&!!rank.data&&!rank.isFetching,staleTime:5*60_000,retry:incidenceRetry,retryDelay,refetchOnWindowFocus:false});
  const matches=useMemo(()=>searching?(searchIndex.data?.rows??[]).map((r,i)=>({r,position:i+1})).filter(({r})=>incidenceSearchText(r.subject).includes(searchTerm)):[],[searching,searchIndex.data,searchTerm]);
  const displayed=searching?matches.slice(searchOffset,searchOffset+FULL_LIMIT):(rank.data?.rows??[]).map((r,i)=>({r,position:offset+i+1}));
  const displayedRows=displayed.map(({r})=>r);
  const row=displayedRows.find(r=>incidenceRowKey(r)===selection)??displayedRows[0];
  function changeSearch(value:string){setSubjectSearch(value);setSearchOffset(0);setSelection("");setTagOffset(0);setSelectedTag(undefined);setTagExpanded(false);}
  const tagLimit=tagExpanded?25:TAG_LIMIT;
  // Rank completes first on a cold recorte. The selected tag request never races that initial scan.
  const detail=useQuery({queryKey:["incidence-tags",owner,activeScope,row?.area,row?.subject,tagOffset,tagLimit],queryFn:({signal})=>loadIncidenceTags(activeScope,row!,tagOffset,tagLimit,signal),enabled:!!revision&&!!row&&!!rank.data&&!rank.isFetching,staleTime:5*60_000,retry:incidenceRetry,retryDelay,refetchOnWindowFocus:false});
  // Stable query keys retain results for the SAME filters on refresh/failure. No stale
  // values from a different institution, year, area or page appear under the new filter.
  useEffect(()=>{
    if(!revision||observedRevision.current===revision)return;
    const previous=observedRevision.current;observedRevision.current=revision;
    const stale=[rank.data,options.data,detail.data].some(v=>v&&incidenceResultVersion(v)!==revision);
    if(previous||stale){
      void meta.refetch();
      for(const kind of ["incidence-rank","incidence-options","incidence-tags"])void queryClient.invalidateQueries({queryKey:[kind,owner]},{cancelRefetch:false});
    }
  },[revision,owner,queryClient,meta.refetch,rank.data,options.data,detail.data]);
  useEffect(()=>{
    if(!revision)return;
    const newest=[rank,options,detail].find(q=>q.isSuccess&&q.data&&q.dataUpdatedAt>version.dataUpdatedAt&&incidenceResultVersion(q.data)!==revision);
    if(newest?.data){
      const key=revision+"/"+incidenceResultVersion(newest.data);
      if(mismatchSeen.current!==key){mismatchSeen.current=key;void version.refetch();}
    }
  },[revision,rank.dataUpdatedAt,options.dataUpdatedAt,detail.dataUpdatedAt,version.dataUpdatedAt,version.refetch]);
  const rowKey=row?incidenceRowKey(row):"";
  useEffect(()=>{setSelectedTag(undefined);setTagOffset(0);setTagExpanded(false);},[rowKey]);
  const error=version.isError||rank.isError||(mode==="exam"&&!!scope.institution&&options.isError)||meta.isError;
  const needsInstitution=mode==="exam"&&!scope.institution;
  const max=(searching?searchIndex.data?.rows[0]?.total:rank.data?.rows[0]?.total)??1;
  const topTag=detail.data?.tags[0]?.total??1;
  const canShow=!!rank.data&&!needsInstitution;
  const updating=version.isFetching||rank.isFetching||detail.isFetching||(mode==="exam"&&!!scope.institution&&options.isFetching);
  const stale=!!rank.data&&(!revision||incidenceResultVersion(rank.data)!==revision||error);
  const detailStale=!!detail.data&&(!revision||incidenceResultVersion(detail.data)!==revision||detail.isError);
  async function refresh(){
    await version.refetch({cancelRefetch:false});
    if(mode==="exam"&&scope.institution)await options.refetch({cancelRefetch:false});
    if(!needsInstitution)await rank.refetch({cancelRefetch:false});
    if(searching)await searchIndex.refetch({cancelRefetch:false});
    if(row)await detail.refetch({cancelRefetch:false});
    void meta.refetch();
  }
  return <section className="min-w-0 space-y-4 border-t border-border pt-6" aria-labelledby="incidence-heading">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 id="incidence-heading" className="study-section-title">Incidência de provas</h2><p className="mt-1 text-sm text-muted-foreground">Descubra o que mais cai e priorize seu planejamento por assunto e subassunto.</p></div><div className="flex flex-wrap items-center gap-2"><span className="chip text-xs font-medium text-primary-text">Banco Público</span><div className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-[var(--canvas-inset)] px-3 text-xs text-muted-foreground" role="status"><span className={cn("size-2 rounded-full",updating?"bg-primary animate-pulse":stale||error?"bg-amber-400":canShow?"bg-success":"bg-muted-foreground")}/>{updating?"Atualizando dados…":stale?"Último resultado":error?"Falha na atualização":canShow?"Dados atualizados":"Escolha o recorte"}<button type="button" className="quiet-action inline-flex min-h-11 items-center gap-1" onClick={()=>void refresh()} disabled={updating} aria-label="Atualizar incidência"><RotateCcw size={15}/> Atualizar</button></div></div></div>
    <div className="paper-card space-y-4 p-3 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3"><div role="group" aria-label="Recorte da incidência" className="flex w-full max-w-sm gap-1 rounded-lg border border-border bg-[var(--canvas-inset)] p-1 sm:w-auto"><button type="button" className="study-toggle min-w-0 flex-1 px-2 text-sm" aria-pressed={mode==="all"} onClick={()=>{setMode("all");changeScope(emptyIncidenceScope);}}>Banco completo</button><button type="button" className="study-toggle min-w-0 flex-1 px-2 text-sm" aria-pressed={mode==="exam"} onClick={()=>{setMode("exam");changeScope(emptyIncidenceScope);}}>Prova específica</button></div><div className="grid flex-1 grid-cols-1 gap-2 sm:max-w-md sm:grid-cols-2">{mode==="all"&&<SelectField label="Modalidade" value={scope.modality} onChange={v=>changeScope({modality:v})} options={modalities} placeholder="Todas" disabled={meta.isPending}/>}<SelectField label="Área" value={scope.area} onChange={v=>changeScope({area:v})} options={areas} placeholder="Todas as áreas" disabled={meta.isPending}/></div></div>
      {mode==="exam"&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_.7fr_1.2fr_1.75fr]">
        <SelectField label="Instituição" value={scope.institution} onChange={v=>changeScope({institution:v,year:"",modality:"",origin:""})} options={institutions} placeholder="Selecione" disabled={meta.isPending}/>
        <SelectField label="Ano" value={scope.year} onChange={v=>changeScope({year:v,modality:"",origin:""})} options={choices((options.data?.years??[]).map(String))} placeholder="Todos os anos" disabled={!scope.institution||options.isPending}/>
        <SelectField label="Modalidade" value={scope.modality} onChange={v=>changeScope({modality:v,origin:""})} options={modalities} placeholder="Todas" disabled={!scope.institution||options.isPending}/>
        <SelectField label="Caderno / edição" value={scope.origin} onChange={v=>changeScope({origin:v})} options={choices(options.data?.origins??[])} placeholder={!scope.year?"Selecione o ano":options.isPending?"Carregando…":!options.data?.origins.length?"Origem não identificada":"Todas as fontes da edição"} disabled={!scope.year||options.isPending||!options.data?.origins.length}/>
      </div>}
      {mode==="exam"&&scope.institution&&scope.year&&!scope.origin&&<p className="text-xs text-muted-foreground">Sem um caderno selecionado, o ranking reúne as questões da instituição e ano, incluindo as de origem menos específica.</p>}
      {error&&<div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 text-sm text-muted-foreground">{canShow?"Não foi possível atualizar. Exibindo o último resultado deste recorte.":"Não foi possível carregar a incidência."} <button type="button" className="quiet-action inline-flex items-center gap-2" onClick={()=>void refresh()}><RotateCcw size={15}/> Tentar novamente</button></div>}
      {needsInstitution&&!error&&<p className="rounded-lg border border-border p-5 text-center text-sm text-muted-foreground">Selecione a instituição para consultar suas provas.</p>}
      {!needsInstitution&&!error&&!canShow&&(version.isPending||rank.isPending)&&<LoadingBlock kind="incidence" label="Calculando a incidência das questões…" />}
      {canShow&&rank.data&&<>
        <div className="grid gap-2 sm:grid-cols-3"><Metric icon={BookOpen} label="Questões analisadas" value={fmt(rank.data.total)}/><Metric icon={Layers3} label="Assuntos distintos" value={fmt(rank.data.subjects)}/><Metric icon={Hash} label="Com pelo menos uma tag" value={pct(rank.data.tagged,rank.data.total)}/></div>
        {rank.data.subjects===0?<p className="rounded-xl border border-border p-6 text-center text-sm text-muted-foreground">Nenhum assunto encontrado neste recorte.</p>:<div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3 rounded-xl border border-border bg-[var(--canvas-inset)] p-3 sm:p-4"><div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 className="font-display text-lg font-semibold">Assuntos mais cobrados</h3><p className="mt-1 text-xs text-muted-foreground">Ranking por quantidade de questões</p></div>{rank.data.subjects>SUMMARY_LIMIT&&<button type="button" className="quiet-action inline-flex min-h-10 items-center gap-1 text-xs text-primary-text" onClick={()=>{setExpanded(v=>!v);changeSearch("");setOffset(0);setSelection("");setTagOffset(0);setSelectedTag(undefined);setTagExpanded(false);}}>{expanded?"Ver resumo":"Ver todos"}<ArrowRight size={13}/></button>}</div>
            {expanded&&<div className="relative"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><input type="search" aria-label="Pesquisar assunto" value={subjectSearch} onChange={e=>changeSearch(e.target.value)} placeholder="Pesquisar assunto…" className="field min-h-11 w-full pl-9 pr-10"/>{subjectSearch&&<button type="button" aria-label="Limpar pesquisa" className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded text-muted-foreground" onClick={()=>changeSearch("")}><X size={16}/></button>}</div>}
            {searching&&searchIndex.isPending&&<LoadingBlock kind="text" label="Buscando posições no ranking…" />}
            {searching&&searchIndex.isError&&<p role="alert" className="text-sm text-muted-foreground">Não foi possível pesquisar o ranking. <button type="button" className="quiet-action" onClick={()=>void searchIndex.refetch()}>Tentar novamente</button></p>}
            {searching&&searchIndex.isSuccess&&<p role="status" className="text-xs text-muted-foreground">{matches.length?fmt(matches.length)+" assunto(s) encontrado(s) · posição no ranking do recorte":"Nenhum assunto encontrado."}</p>}
            <div className="space-y-1">{displayed.map(({r,position})=>{const chosen=row&&incidenceRowKey(r)===incidenceRowKey(row);return <button type="button" key={incidenceRowKey(r)} aria-pressed={!!chosen} onClick={()=>{setSelection(incidenceRowKey(r));setTagOffset(0);setSelectedTag(undefined);setTagExpanded(false);}} className={cn("grid w-full min-w-0 grid-cols-[1.5rem_minmax(0,1fr)_auto_1rem] items-center gap-2 rounded-lg border border-transparent px-2 py-3 text-left hover:bg-muted/40 sm:px-3",chosen&&"border-[var(--wine-light)] bg-[var(--wine-deep)]")}><span className="text-center text-xs font-semibold text-muted-foreground tabular-nums">{String(position).padStart(2,"0")}</span><div className="min-w-0 space-y-1"><p className="break-words text-sm font-semibold">{r.subject}</p><div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><span>{r.area}</span>{r.topTag&&<span className="max-w-full break-words rounded border border-[var(--wine-light)] bg-[var(--brand-wine)] px-1.5 py-0.5 text-[10px] text-primary-text">{r.ties>1?`${r.ties} tags empatadas`:`${r.topTag} · ${fmt(r.tagTotal??0)}`}</span>}</div><div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{width:`${100*r.total/Math.max(1,max)}%`}}/></div></div><div className="text-right tabular-nums"><strong className="block text-base font-semibold">{fmt(r.total)}</strong><span className="text-xs text-muted-foreground">{pct(r.total,(searching?searchIndex.data?.total:rank.data!.total)??rank.data!.total)}</span></div><ChevronRight className="text-primary-text" size={16} aria-hidden="true"/></button>})}</div>
            {searching&&matches.length>FULL_LIMIT&&<Pager offset={searchOffset} limit={FULL_LIMIT} total={matches.length} label="Páginas da pesquisa" change={n=>{setSearchOffset(n);setSelection("");}}/>}
            {expanded&&!searching&&rank.data.subjects>limit&&<Pager offset={offset} limit={limit} total={rank.data.subjects} label="Páginas de assuntos" change={n=>{setOffset(n);setSelection("");setTagOffset(0);setSelectedTag(undefined);setTagExpanded(false);}}/>}
          </div>
          {row&&<aside className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-[var(--canvas-inset)] p-4 sm:p-5" aria-label="Subassuntos do assunto selecionado"><div><p className="text-[10px] font-semibold uppercase tracking-widest text-primary-text">Subassuntos · tags</p><h3 className="mt-2 break-words font-display text-2xl font-semibold">{row.subject}</h3><p className="mt-1 text-sm text-muted-foreground">{row.area}</p></div><p className="flex flex-wrap items-baseline gap-2 border-b border-border pb-3"><strong className="text-3xl font-semibold tabular-nums">{fmt(row.total)}</strong><span className="text-xs text-muted-foreground">questões deste assunto</span></p>
            <div><div className="mb-2 flex flex-wrap items-center justify-between gap-1"><h4 className="text-sm font-semibold">Tags mais frequentes</h4><span className="text-[10px] text-muted-foreground">Questões · % do assunto</span></div>{detail.isPending?<LoadingBlock kind="text" label="Calculando tags…" />:detail.isError?<button className="quiet-action text-xs" type="button" onClick={()=>void detail.refetch()}>Tentar carregar tags novamente</button>:!detail.data?.tags.length?<p className="text-xs text-muted-foreground">Nenhuma tag cadastrada neste recorte.</p>:<div className="space-y-1">{detail.data.tags.map(t=><button key={t.key} type="button" aria-pressed={selectedTag===t.tag} onClick={()=>setSelectedTag(v=>v===t.tag?undefined:t.tag)} className={cn("w-full rounded-md border border-transparent px-1 py-2 text-left hover:bg-muted/40",selectedTag===t.tag&&"border-[var(--wine-light)] bg-[var(--wine-deep)]")}><div className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 break-words font-medium">{t.tag}{selectedTag===t.tag&&<Check className="ml-1 inline size-3 text-primary-text"/>}</span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{fmt(t.total)} · {pct(t.total,detail.data!.total)}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[var(--rose)] transition-[width]" style={{width:`${100*t.total/Math.max(1,topTag)}%`}}/></div></button>)}</div>}
            {detail.data&&detail.data.tagCount>TAG_LIMIT&&<button type="button" className="quiet-action mt-2 text-xs text-primary-text" onClick={()=>{setTagExpanded(v=>!v);setTagOffset(0);}}>{tagExpanded?"Ver resumo das tags":"Ver todas as tags"}</button>}{tagExpanded&&detail.data&&detail.data.tagCount>tagLimit&&<Pager offset={tagOffset} limit={tagLimit} total={detail.data.tagCount} label="Páginas de tags" change={n=>{setTagOffset(n);setSelectedTag(undefined);}}/>}</div>
            <p className="text-xs leading-relaxed text-muted-foreground">Contagem de questões únicas com cada tag. Tags podem coexistir na mesma questão. Selecione uma tag para filtrar o botão de questões.</p><div className="mt-auto grid gap-2 sm:grid-cols-2"><Link className="btn-primary inline-flex min-h-11 items-center justify-center gap-1 px-2 text-xs" to="/banco-publico" search={incidenceBankFilters(activeScope,row,selectedTag)}>{selectedTag?"Ver questões da tag":"Ver questões"}<ArrowRight size={15}/></Link><ChecklistAction owner={owner} row={row} rows={displayedRows}/></div></aside>}
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>Fonte: questões cadastradas no Caderno.</span><span>Percentuais do recorte selecionado; barras relativas ao maior valor exibido.</span></div>
      </>}
    </div>
  </section>;
}