import { QTYPES, questionType } from "@/lib/store";
import { createFileRoute } from "@tanstack/react-router";
import { SwipeList } from "@/components/SwipeList";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { orderByIds, shuffle } from "@/lib/shuffle";
import { usePublicBank, type PublicQuestion } from "@/lib/public-bank";
import { validateQuestion, type DraftType } from "@/lib/validate";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import { JsonImporter } from "@/components/JsonImporter";
import { InsertTableButton } from "@/components/RichText";
import { QuestionCard, SubjectFilter, normKey } from "@/components/QuestionCard";
import { FilterPanel } from "@/components/FilterPanel";
import { ImagePicker } from "@/components/ImagePicker";
import { cn } from "@/lib/utils";
import { PublicBulkBar } from "@/components/PublicBulkBar";
import { QuestionToCard } from "@/components/QuestionToCard";
import { DuplicateCleaner } from "@/components/DuplicateCleaner";

export const Route = createFileRoute("/banco-publico")({
  head: () => ({
    meta: [
      { title: "Banco Público — Caderno de Questões" },
      { name: "description", content: "Resolva as questões do banco geral, com filtros por disciplina, instituição, tipo e ano." },
      { property: "og:title", content: "Banco Público — Caderno de Questões" },
      { property: "og:description", content: "Banco geral de questões para todos os usuários." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { assunto?: string; status?: string; q?: string } => ({
    ...(typeof s["q"] === "string" ? { q: s["q"] } : {}),
    ...(typeof s["assunto"] === "string" ? { assunto: s["assunto"] } : {}),
    ...(typeof s["status"] === "string" ? { status: s["status"] } : {}),
  }),
  component: BancoPublico,
});

const PSORTS = {
  padrao: "Padrão",
  "ano-desc": "Ano (recente → antigo)",
  "ano-asc": "Ano (antigo → recente)",
  resp: "Não respondidas primeiro",
  instituicao: "Instituição (A → Z)",
  area: "Área (A → Z)",
  assunto: "Assunto (A → Z)",
  "dif-asc": "Dificuldade (Fácil → Difícil)",
  "dif-desc": "Dificuldade (Difícil → Fácil)",
} as const;

const STATUS = ["Todas", "Não respondidas", "Respondidas", "Acertadas", "Erradas"] as const;

function Select({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <select className="rounded border border-border bg-card px-2 py-1.5 text-sm text-foreground" value={value} onChange={(e) => onChange(e.target.value)}>
        {["Todos", ...options].map((o) => <option key={o}>{o}</option>)}
      </select>
    </label>
  );
}

const HL_KEY = "public-highlights";
function usePublicHighlights() {
  const [hls, setHls] = useState<Record<string, string[]>>({});
  useEffect(() => { try { setHls(JSON.parse(localStorage.getItem(HL_KEY) || "{}")); } catch { /* ignore */ } }, []);
  const saveHl = (id: string, h: string[]) => setHls((p) => { const n = { ...p, [id]: h }; if (!h.length) delete n[id]; localStorage.setItem(HL_KEY, JSON.stringify(n)); return n; });
  return { hls, saveHl };
}

function BancoPublico() {
  const { hls, saveHl } = usePublicHighlights();
  const bank = usePublicBank();
  const { questions, attempts, isAdmin } = bank;
  const [area, setArea] = useState<string[]>([]);
  const sp = Route.useSearch();
  const [subject, setSubject] = useState<string[]>(sp.assunto ? [sp.assunto] : []);
  const [banca, setBanca] = useState<string[]>([]);
  const [tipo, setTipo] = useState<string[]>([]);
  const [ano, setAno] = useState<string[]>([]);
  const toggle = (set: (f: (p: string[]) => string[]) => void) => (v: string) =>
    set((p) => (v === "Todos" ? [] : p.some((x) => normKey(x) === normKey(v)) ? p.filter((x) => normKey(x) !== normKey(v)) : [...p, v]));
  const [status, setStatus] = useState<(typeof STATUS)[number]>((STATUS as readonly string[]).includes(sp.status ?? "") ? (sp.status as (typeof STATUS)[number]) : "Todas");
  const [search, setSearch] = useState("");
  const [groupBy, setGroupBy] = useState<"nenhum" | "area" | "assunto" | "instituicao" | "ano">("nenhum");
  const [editing, setEditing] = useState<PublicQuestion | "new" | null>(null);
  const [round, setRound] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());

  const uniq = (f: (q: PublicQuestion) => string | null) => [...new Set(questions.map(f).filter(Boolean) as string[])].sort();
  // Snapshot de tentativas: só atualiza quando filtros/ordem mudam, para a questão respondida não sumir/pular.
  const [snap, setSnap] = useState(attempts);
  const [sort, setSort] = useState<keyof typeof PSORTS>("padrao");
  const filtersKey = JSON.stringify([area, subject, banca, tipo, ano, status, search, sp.q]);
  const [randomOrder, setRandomOrder] = useState<{ key: string; ids: string[] } | null>(null);
  const [shuffleRound, setShuffleRound] = useState(0);
  const shuffledIds = randomOrder?.key === filtersKey ? randomOrder.ids : null;
  useEffect(() => { setSnap(attempts); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, subject, banca, tipo, ano, status, search, sort, round, bank.ready]);
  const list = useMemo(() => questions.filter((q) => {
    const a = snap[q.id];
    if (area.length && !area.includes(q.area)) return false;
    if (sp.q && q.id !== sp.q) return false;
    if (subject.length && !subject.some((x) => normKey(x) === normKey(q.subject))) return false;
    if (banca.length && !banca.includes(q.instituicao ?? "")) return false;
    if (ano.length && !ano.includes(String(q.ano))) return false;
    if (tipo.length && !tipo.includes(questionType(q))) return false;
    if (status === "Não respondidas" && a) return false;
    if (status === "Respondidas" && !a) return false;
    if (status === "Acertadas" && !a?.correct) return false;
    if (status === "Erradas" && (!a || a.correct)) return false;
    if (search && !q.statement.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }), [questions, snap, area, subject, banca, tipo, ano, status, search, sp.q]);
  const baseSorted = useMemo(() => {
    if (sort === "padrao") return list;
    const dr = (q: PublicQuestion) => { const i = ["Fácil", "Média", "Difícil"].indexOf(q.difficulty ?? ""); return i < 0 ? 99 : i; };
    const key: (q: PublicQuestion) => number | string = {
      "ano-desc": (q: PublicQuestion) => (q.ano ? -q.ano : 1),
      "ano-asc": (q: PublicQuestion) => q.ano ?? 99999,
      resp: (q: PublicQuestion) => (snap[q.id] ? 1 : 0),
      instituicao: (q: PublicQuestion) => q.instituicao ?? "\uffff",
      area: (q: PublicQuestion) => q.area,
      assunto: (q: PublicQuestion) => q.subject,
      "dif-asc": dr,
      "dif-desc": (q: PublicQuestion) => (dr(q) === 99 ? 99 : -dr(q)),
    }[sort];
    return [...list].sort((a, b) => { const x = key(a), y = key(b); return typeof x === "string" ? x.localeCompare(y as string) : x - (y as number); });
  }, [list, sort, snap]);
  const sorted = useMemo(() => shuffledIds ? orderByIds(baseSorted, shuffledIds) : baseSorted, [baseSorted, shuffledIds]);

  const PAGE = 50;
  const [page, setPage] = useState(0);
  const handleShuffle = () => {
    setRandomOrder({ key: filtersKey, ids: shuffle(baseSorted.map((q) => q.id)) });
    setGroupBy("nenhum");
    setPage(0);
    setShuffleRound((r) => r + 1);
  };
  useEffect(() => setPage(0), [area, subject, banca, tipo, ano, status, search, sort, groupBy]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const paged = useMemo(() => sorted.slice(cur * PAGE, cur * PAGE + PAGE), [sorted, cur]);
  const go = (p: number) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const pager = pages > 1 && (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <button className="chip" disabled={cur === 0} onClick={() => go(cur - 1)}>← Anterior</button>
      <select className="rounded border border-border bg-card px-2 py-1" value={cur} onChange={(e) => go(Number(e.target.value))}>
        {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>Página {i + 1} de {pages}</option>)}
      </select>
      <button className="chip" disabled={cur >= pages - 1} onClick={() => go(cur + 1)}>Próxima →</button>
      <span className="text-muted-foreground">{sorted.length} questões</span>
    </div>
  );

  const groups = useMemo(() => {
    if (groupBy === "nenhum") return [["Todas", paged]] as [string, typeof paged][];
    const m = new Map<string, typeof paged>();
    paged.forEach((q) => {
      const k = groupBy === "area" ? q.area : groupBy === "assunto" ? q.subject : groupBy === "instituicao" ? (q.instituicao ?? "Sem instituição") : (q.ano ? String(q.ano) : "Sem ano");
      m.set(k, [...(m.get(k) ?? []), q]);
    });
    return [...m.entries()].sort((a, b) => groupBy === "ano" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
  }, [paged, groupBy]);

  const right = Object.values(attempts).filter((a) => a.correct).length;
  const done = Object.keys(attempts).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-5xl">Banco Público</h1>
          <p className="mt-2 text-sm text-muted-foreground">{questions.length} questões · {done} respondidas · {right} acertos</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <button className="btn-primary" onClick={() => setEditing("new")}>Adicionar questão</button>}
          {done > 0 && <button className="chip" onClick={() => { if (confirm("Apagar todo o seu progresso no banco público?")) { void bank.reset(); setRound((r) => r + 1); } }}>Resetar progresso</button>}
        </div>
      </div>

      {isAdmin && <DuplicateCleaner className="chip" questions={questions} keepScore={(q) => (attempts[q.id] ? 1 : 0)} remove={bank.removeMany} />}
      {isAdmin && <JsonImporter title="Importar JSON no Banco Público" existing={questions} onImport={async (items) => { await bank.saveMany(items.map((q) => ({ ...q, images: q.images ?? [] })) as never); }} />}
      {editing === "new" && <PublicForm q={null} onClose={() => setEditing(null)} onSave={bank.save} />}

      <FilterPanel className="paper-card grid gap-3 p-4" active={area.length + tipo.length + subject.length + banca.length + ano.length + (status !== STATUS[0] ? 1 : 0)}
        top={<input className="w-full rounded border border-border bg-card px-2 py-1.5 text-sm" placeholder="Buscar no enunciado…" value={search} onChange={(e) => setSearch(e.target.value)} />}>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Área</p>
          <SubjectFilter subjects={uniq((q) => q.area)} multi={area} onChange={(v) => { toggle(setArea)(v); setSubject([]); }} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Tipo</p>
          <SubjectFilter subjects={QTYPES} multi={tipo} onChange={toggle(setTipo)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Assunto</p>
          <SubjectFilter subjects={[...new Set(questions.filter((q) => !area.length || area.includes(q.area)).map((q) => q.subject))].sort()} multi={subject} onChange={toggle(setSubject)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Instituição</p>
          <SubjectFilter subjects={uniq((q) => q.instituicao)} multi={banca} onChange={toggle(setBanca)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Ano</p>
          <SubjectFilter subjects={uniq((q) => (q.ano ? String(q.ano) : null)).reverse()} multi={ano} onChange={toggle(setAno)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {STATUS.map((s) => <button key={s} className={cn("chip", status === s && "chip-active")} onClick={() => setStatus(s)}>{s}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Agrupar:</span>
          {(["nenhum", "area", "assunto", "instituicao", "ano"] as const).map((g) => (
            <button key={g} onClick={() => setGroupBy(g)} className={cn("chip", groupBy === g && "chip-active")}>
              {g === "nenhum" ? "Sem grupos" : g === "area" ? "Por área" : g === "assunto" ? "Por assunto" : g === "instituicao" ? "Por instituição" : "Por ano"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Ordenar:</span>
          <select className="chip bg-background" value={shuffledIds ? "random" : sort} onChange={(e) => { if (e.target.value === "random") handleShuffle(); else { setRandomOrder(null); setSort(e.target.value as keyof typeof PSORTS); setPage(0); setShuffleRound((r) => r + 1); } }}>
            {Object.entries(PSORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="random">Aleatória</option>
          </select>
        </label>
      </FilterPanel>
      <Button variant="outline" size="sm" onClick={handleShuffle} disabled={list.length < 2} aria-label="Embaralhar questões" title="Embaralhar questões"><Shuffle /><span>Embaralhar</span></Button>

      {isAdmin && sel.size > 0 && <PublicBulkBar ids={[...sel]} total={list.length} onAll={() => setSel(new Set(list.map((q) => q.id)))} onDone={() => setSel(new Set())} update={bank.updateMany} remove={bank.removeMany} />}

      {!bank.ready ? <p className="text-center text-muted-foreground">Carregando…</p> : list.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">Nenhuma questão encontrada.</p>
      ) : (() => {
        let n = cur * PAGE;
        return <>{pager}{groups.map(([name, qs]) => (
          <details key={name} open className="group-section">
            {groupBy !== "nenhum" && (
              <summary className="group-summary">
                <span className="font-display text-2xl">{name}</span>
                <span className="text-sm text-muted-foreground">
                  {qs.length} {qs.length === 1 ? "questão" : "questões"} · {qs.filter((q) => attempts[q.id]?.correct).length} acertos
                </span>
              </summary>
            )}
            <SwipeList className="mt-4 space-y-6" offset={n} resetKey={`${cur}-${groupBy}-${sort}-${filtersKey}-${shuffleRound}`} {...(groupBy === "nenhum" ? { page: cur, totalPages: pages, onNextPage: () => go(cur + 1), onPrevPage: () => go(cur - 1) } : {})}>
              {qs.map((q) => renderQuestion(q, ++n))}
            </SwipeList>
          </details>
        ))}{pager}</>;
      })()}
    </div>
  );

  function renderQuestion(q: PublicQuestion, i: number) {
        const a = attempts[q.id];
        return (
          <div key={q.id + round} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {isAdmin && <input type="checkbox" aria-label="Selecionar questão" className="h-4 w-4 accent-primary" checked={sel.has(q.id)} onChange={(e) => setSel((p) => { const n = new Set(p); if (e.target.checked) n.add(q.id); else n.delete(q.id); return n; })} />}
              {q.instituicao && <span className="tag">{q.instituicao}</span>}
              {q.ano && <span className="tag">{q.ano}</span>}
              {a && <span className={cn("tag", a.correct ? "text-success" : "text-primary")}>{a.correct ? "✓ Acertou" : "✗ Errou"}</span>}
              {a && <button className="text-primary underline" onClick={() => { void bank.reset([q.id]); setRound((r) => r + 1); }}>Refazer</button>}
              {isAdmin && (
                <span className="ml-auto flex gap-3">
                  <button aria-label="Editar" onClick={() => setEditing(q)}><Pencil className="h-4 w-4" /></button>
                  <button aria-label="Excluir" onClick={() => confirm("Excluir esta questão do banco público?") && bank.remove(q.id).catch((e) => toast.error(e.message))}><Trash2 className="h-4 w-4" /></button>
                </span>
              )}
            </div>
            {editing !== "new" && editing?.id === q.id ? <PublicForm key={q.id} q={q} onClose={() => setEditing(null)} onSave={bank.save} /> : <QuestionCard q={q} index={i} attempt={a} onAnswer={(l, ms, resp) => void bank.answer(q, l, resp, ms)} highlights={hls[q.id] ?? []} onHighlights={(h) => saveHl(q.id, h)} reportable />}
          </div>
        );
  }
}

function PublicForm({ q, onClose, onSave }: { q: PublicQuestion | null; onClose: () => void; onSave: ReturnType<typeof usePublicBank>["save"] }) {
  const initType: DraftType = q ? questionType(q) : "Fechadas";
  const [f, setF] = useState({
    area: q?.area ?? "", subject: q?.subject ?? "", instituicao: q?.instituicao ?? "", ano: q?.ano ? String(q.ano) : "",
    statement: q?.statement ?? "", explanation: q?.explanation ?? "",
  });
  const [tipo, setTipo] = useState<DraftType>(initType);
  const [texts, setTexts] = useState<string[]>(q && (initType === "Fechadas" || initType === "V/F") ? q.options.map((o) => o.text) : blankFor(initType).texts);
  const [answer, setAnswer] = useState(q?.answer ?? blankFor(initType).answer);
  const [images, setImages] = useState<string[]>(q?.images ?? []);
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState(false);
  const inp = "w-full rounded border border-border bg-card px-2 py-1.5 text-sm";
  async function submit() {
    const built = buildOptions(tipo, texts, answer);
    const err = validateQuestion({ ...f, options: built.options, answer: built.answer ?? "", tipo });
    if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      await onSave({
        area: f.area.trim() || "Geral", subject: f.subject.trim(), instituicao: f.instituicao.trim() || null, ano: f.ano ? Number(f.ano) : null,
        statement: f.statement.trim(), answer: built.answer?.toUpperCase() ?? null, explanation: f.explanation.trim() || null,
        options: built.options, images,
      }, q?.id);
      toast.success("Questão salva");
      onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="paper-card space-y-3 p-5">
      <h2 className="font-display text-2xl">{q ? "Editar questão" : "Nova questão pública"}</h2>
      <div className="grid grid-cols-2 gap-3">
        <input className={inp} placeholder="Área" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} />
        <input className={inp} placeholder="Disciplina/assunto *" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        <input className={inp} placeholder="Instituição" value={f.instituicao} onChange={(e) => setF({ ...f, instituicao: e.target.value })} />
        <input className={inp} placeholder="Ano" inputMode="numeric" value={f.ano} onChange={(e) => setF({ ...f, ano: e.target.value })} />
      </div>
      <textarea className={inp} rows={4} placeholder="Enunciado *" value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })} />
      <InsertTableButton onInsert={(t) => setF((x) => ({ ...x, statement: x.statement + t }))} />
      <div><p className="mb-1 text-xs text-muted-foreground">Imagens</p><ImagePicker images={images} onChange={setImages} /></div>
      <TypeFields tipo={tipo} onTipo={setTipo} texts={texts} onTexts={setTexts} answer={answer} onAnswer={setAnswer} />
      <textarea className={inp} rows={3} placeholder={tipo === "Discursivas" ? "Resposta modelo" : "Comentário/explicação (opcional)"} value={f.explanation} onChange={(e) => setF({ ...f, explanation: e.target.value })} />
      <InsertTableButton onInsert={(t) => setF((x) => ({ ...x, explanation: x.explanation + t }))} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? "Salvando…" : "Salvar"}</button>
        <button className="chip" onClick={onClose}>Cancelar</button>
        <button className="chip" onClick={() => setCard((v) => !v)}>Gerar flashcard</button>
      </div>
      {card && <QuestionToCard src={{ images, area: f.area, subject: f.subject, statement: f.statement, explanation: f.explanation, ...(() => { const b = buildOptions(tipo, texts, answer); return { options: b.options, answer: b.answer ?? "" }; })() }} onClose={() => setCard(false)} />}
    </div>
  );
}
