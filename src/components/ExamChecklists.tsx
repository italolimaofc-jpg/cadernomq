import { useEffect, useId, useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import {
  CHECKLIST_EVENT, PANEL_PLAN_EVENT, PANEL_PLAN_KEY, addChecklistTopics, addPlannedExam, checklistStorageKey,
  readChecklist, readPanelPlan, type PlannedExam, type TopicItem,
} from "@/lib/exam-checklists";

function errorText(error: unknown) {
  return error instanceof Error && ["Use até", "Preencha", "Já existe"].some((prefix) => error.message.startsWith(prefix))
    ? error.message
    : "Não foi possível salvar ou carregar neste aparelho. Tente novamente.";
}

function ExamTopicList({ owner, examId, planning=false }: { owner: string; examId: string; planning?: boolean }) {
  const field = useId();
  const [items, setItems] = useState<TopicItem[]>([]);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const key = checklistStorageKey(owner, examId);
  useEffect(() => {
    const load = () => {
      try { setItems(readChecklist(localStorage, owner, examId)); setReady(true); setError(""); }
      catch (error) { setError(errorText(error)); setReady(false); }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === key || event.key === null) load(); };
    load();
    const onChecklist = (event: Event) => { if ((event as CustomEvent<string>).detail === key) load(); };
    window.addEventListener(CHECKLIST_EVENT, onChecklist);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(CHECKLIST_EVENT,onChecklist); };
  }, [owner, examId, key]);

  function change(update: (list: TopicItem[]) => TopicItem[]) {
    try {
      const next = update(readChecklist(localStorage, owner, examId));
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setError("");
      return true;
    } catch (error) {
      setError(errorText(error));
      return false;
    }
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    let count = 0;
    const saved = change((old) => {
      const next = addChecklistTopics(old, draft, () => crypto.randomUUID());
      count = next.length - old.length;
      return next;
    });
    if (saved) {
      setDraft("");
      setNotice(count === 0 ? "Esses assuntos já estão na lista." : count === 1 ? "Assunto adicionado." : `${count} assuntos adicionados.`);
    }
  }

  const done = items.filter((item) => item.done).length;
  return (
    <div className={planning?"min-w-0 space-y-3":"min-w-0 space-y-3 border-t border-border pt-3"}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {ready && <>
        <div className="space-y-1">
          <div className={planning?"flex flex-wrap items-center justify-between gap-1":""}>{planning&&<span className="text-xs font-medium text-muted-foreground">Progresso da revisão</span>}<p role="status" className={planning?"text-xs font-semibold text-primary-text":"text-sm font-medium"}>{done} de {items.length} assuntos estudados</p></div>
          <progress className="block h-2 w-full accent-primary" max={Math.max(1, items.length)} value={done} aria-label="Progresso dos assuntos" />
        </div>
        {items.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há assuntos nesta prova.</p> : (
          <ul className={planning?"planning-topic-list space-y-1.5":"divide-y divide-border"}>
            {items.map((item) => (
              <li key={item.id} className={planning?"planning-topic-item flex min-w-0 items-center justify-between gap-2":"flex min-w-0 items-center justify-between gap-2"}>
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1.5 text-sm">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={item.done}
                    onChange={(event) => {
                      const done = event.currentTarget.checked;
                      change((old) => old.map((entry) => entry.id === item.id ? { ...entry, done } : entry));
                    }} />
                  <span className={"break-words [overflow-wrap:anywhere]" + (item.done ? " text-muted-foreground line-through" : "")}>{item.text}</span>
                </label>
                <button type="button" className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-destructive"
                  aria-label={`Remover assunto: ${item.text}`}
                  onClick={() => {
                    if (window.confirm(`Remover “${item.text}” deste checklist?`)) {
                      change((old) => old.filter((entry) => entry.id !== item.id));
                    }
                  }}>{planning?<X className="size-4" aria-hidden="true"/>:<Trash2 className="size-4" aria-hidden="true" />}</button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} data-caderno-update-block={draft.trim() ? "" : undefined} className={planning?"planning-topic-form":"space-y-2"}>
          <label htmlFor={field} className={planning?"sr-only":"block text-sm font-medium"}>Assuntos da prova</label>
          <textarea id={field} value={draft} onChange={(event) => { setDraft(event.target.value); setNotice(""); }}
            className={planning?"field min-h-11 w-full min-w-0 resize-y":"field min-h-20 w-full"} rows={planning?1:2} maxLength={30000} placeholder="Digite ou cole um assunto por linha" />
          <button type="submit" disabled={!draft.trim()} className={planning?"btn-primary min-h-11 self-stretch":"btn-primary min-h-11 gap-2"} aria-label="Adicionar assuntos">
            <Plus className="size-4" aria-hidden="true" /> <span className={planning?"sr-only":""}>Adicionar assuntos</span>
          </button>
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </form>
        {planning&&<p className="text-xs text-muted-foreground">Dica: adicione assuntos também pela incidência de provas.</p>}
      </>}
    </div>
  );
}

export default function ExamChecklists({ owner, planning=false }: { owner: string; planning?: boolean }) {
  const selector = useId();
  const [exams, setExams] = useState<PlannedExam[]>([]);
  const [selected, setSelected] = useState("");
  const [ready, setReady] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () => {
      try {
        const next = readPanelPlan(localStorage).exams.filter((exam) => !exam.owner || exam.owner === owner).sort((a, b) => b.date.localeCompare(a.date));
        setExams(next);
        setSelected((current) => next.some((e) => e.id === current) ? current : (next[0]?.id ?? ""));
        setReady(true);
      } catch (error) {
        setError(errorText(error));
        setReady(false);
      }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === PANEL_PLAN_KEY || event.key === null) load(); };
    load();
    window.addEventListener(PANEL_PLAN_EVENT, load);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PANEL_PLAN_EVENT, load);
      window.removeEventListener("storage", onStorage);
    };
  }, [owner]);
  function addExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const id = addPlannedExam(owner, name, date);
      setSelected(id);
      setCreating(false);
      setName("");
      setDate("");
      setError("");
    } catch (error) { setError(errorText(error)); }
  }

  return (
    <div className={planning?"planning-card-content min-w-0 space-y-4":"min-w-0 space-y-3 border-t border-border p-4 sm:p-5"}>
      {!planning&&<p className="text-sm text-muted-foreground">Organize os assuntos de cada prova do calendário e marque o que já estudou. As listas são salvas neste aparelho.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {ready && <>
        {exams.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <label htmlFor={selector} className="min-w-0 flex-1 space-y-1 text-sm font-medium">
              <span className={planning?"sr-only":""}>Prova</span>
              <select id={selector} value={selected} onChange={(e) => setSelected(e.target.value)} className="field min-h-11 w-full">
                {exams.map(({ id, name, date }) => <option key={id} value={id}>{name} · {date.split("-").reverse().join("/")}</option>)}
              </select>
            </label>
            <button type="button" className="chip min-h-11" aria-expanded={creating} onClick={() => setCreating(!creating)}>
              {creating ? "Cancelar" : "Nova prova"}
            </button>
          </div>
        )}
        {planning&&!exams.length&&<div className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-[var(--canvas-inset)] p-4"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--brand-wine)] text-primary-text"><Plus size={20}/></span><div className="min-w-0"><p className="font-semibold">Nenhuma prova cadastrada</p><p className="mt-1 text-xs text-muted-foreground">Cadastre uma prova para montar seu checklist.</p></div></div>}
        {(creating || !exams.length) && (
          <form onSubmit={addExam} data-caderno-update-block={name.trim() || date ? "" : undefined} className={planning?"grid min-w-0 gap-3":"flex min-w-0 flex-wrap items-end gap-2"}>
            <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">
              Nome da prova
              <input className="field min-h-11 w-full" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: P1 de Pediatria" />
            </label>
            <label className="space-y-1 text-sm font-medium">
              Data
              <input className="field min-h-11 w-full" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <button type="submit" className="btn-primary min-h-11" disabled={!name.trim() || !date}>{planning&&<Plus className="size-4" aria-hidden="true"/>} Cadastrar prova</button>
          </form>
        )}
        {selected && <ExamTopicList key={selected} owner={owner} examId={selected} planning={planning} />}
        {planning&&<p className="text-xs text-muted-foreground">Sua lista é salva neste aparelho.</p>}
      </>}
    </div>
  );
}
