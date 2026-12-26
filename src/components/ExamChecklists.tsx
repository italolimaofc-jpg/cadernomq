import { useEffect, useId, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  CHECKLIST_EVENT, PANEL_PLAN_EVENT, PANEL_PLAN_KEY, addChecklistTopics, addPlannedExam, checklistStorageKey,
  readChecklist, readPanelPlan, type PlannedExam, type TopicItem,
} from "@/lib/exam-checklists";

function errorText(error: unknown) {
  return error instanceof Error && ["Use até", "Preencha", "Já existe"].some((prefix) => error.message.startsWith(prefix))
    ? error.message
    : "Não foi possível salvar ou carregar neste aparelho. Tente novamente.";
}

function ExamTopicList({ owner, examId }: { owner: string; examId: string }) {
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
    <div className="min-w-0 space-y-3 border-t border-border pt-3">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {ready && <>
        <div className="space-y-1">
          <p role="status" className="text-sm font-medium">{done} de {items.length} assuntos estudados</p>
          <progress className="block h-2 w-full accent-primary" max={Math.max(1, items.length)} value={done} aria-label="Progresso dos assuntos" />
        </div>
        {items.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há assuntos nesta prova.</p> : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0 items-center justify-between gap-2">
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
                  }}><Trash2 className="size-4" aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} data-caderno-update-block={draft.trim() ? "" : undefined} className="space-y-2">
          <label htmlFor={field} className="block text-sm font-medium">Assuntos da prova</label>
          <textarea id={field} value={draft} onChange={(event) => { setDraft(event.target.value); setNotice(""); }}
            className="field min-h-20 w-full" rows={2} maxLength={30000} placeholder="Digite ou cole um assunto por linha" />
          <button type="submit" disabled={!draft.trim()} className="btn-primary min-h-11 gap-2">
            <Plus className="size-4" aria-hidden="true" /> Adicionar assuntos
          </button>
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </form>
      </>}
    </div>
  );
}

export default function ExamChecklists({ owner }: { owner: string }) {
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
    <div className="min-w-0 space-y-3 border-t border-border p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">Organize os assuntos de cada prova do calendário e marque o que já estudou. As listas são salvas neste aparelho.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {ready && <>
        {exams.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <label htmlFor={selector} className="min-w-40 flex-1 space-y-1 text-sm font-medium">
              Prova
              <select id={selector} value={selected} onChange={(e) => setSelected(e.target.value)} className="field min-h-11 w-full">
                {exams.map(({ id, name, date }) => <option key={id} value={id}>{name} · {date.split("-").reverse().join("/")}</option>)}
              </select>
            </label>
            <button type="button" className="chip min-h-11" aria-expanded={creating} onClick={() => setCreating(!creating)}>
              {creating ? "Cancelar" : "Nova prova"}
            </button>
          </div>
        )}
        {(creating || !exams.length) && (
          <form onSubmit={addExam} data-caderno-update-block={name.trim() || date ? "" : undefined} className="flex min-w-0 flex-wrap items-end gap-2">
            <label className="min-w-40 flex-1 space-y-1 text-sm font-medium">
              Nome da prova
              <input className="field min-h-11 w-full" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: P1 de Pediatria" />
            </label>
            <label className="space-y-1 text-sm font-medium">
              Data
              <input className="field min-h-11 w-full" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <button type="submit" className="btn-primary min-h-11" disabled={!name.trim() || !date}>Cadastrar prova</button>
          </form>
        )}
        {selected && <ExamTopicList key={selected} owner={owner} examId={selected} />}
      </>}
    </div>
  );
}
