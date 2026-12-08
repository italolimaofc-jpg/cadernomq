import { QTYPES, TIPO_DB, questionType } from "@/lib/store";
import { createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { SwipeList } from "@/components/SwipeList";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PAGE_SIZE, parsePublicSearch, type PublicFilters } from "@/lib/public-query";
import { usePublicBank, type PublicQuestion } from "@/lib/public-bank";
import { validateQuestion, type DraftType } from "@/lib/validate";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import { JsonImporter } from "@/components/JsonImporter";
import { InsertTableButton } from "@/components/RichText";
import { QuestionCard, SubjectFilter } from "@/components/QuestionCard";
import { FilterPanel } from "@/components/FilterPanel";
import { ImagePicker } from "@/components/ImagePicker";
import { cn } from "@/lib/utils";
import { PublicBulkBar } from "@/components/PublicBulkBar";
import { QuestionToCard } from "@/components/QuestionToCard";
import { DuplicateChecker } from "@/components/DuplicateChecker";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { MAX_PUBLIC_TAGS, publicTagKey } from "@/lib/public-tags";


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
  validateSearch: (input: Partial<PublicFilters> & { assunto?: string } & SearchSchemaInput) => parsePublicSearch(input),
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
  const sp = Route.useSearch();
  const navigate = Route.useNavigate();
  const bank = usePublicBank(sp);
  const { questions, attempts, isAdmin } = bank;
  const { area, subject, banca, tipo, ano, tags, status, sort, page } = sp;
  const update = (patch: Partial<typeof sp>) => { setSel(new Set()); void navigate({ search: prev => ({ ...prev, ...patch, page: patch.page ?? 0 }) }); };
  const toggleField = (field: 'area' | 'subject' | 'banca' | 'tipo' | 'ano', value: string) => {
    const values = sp[field];
    const next = value === 'Todos' ? [] : values.includes(value) ? values.filter(x => x !== value) : [...values, value];
    update({ [field]: next, ...(field === 'area' ? { subject: [] } : {}) });
  };
  const selectedTagKeys = new Set(tags.map(publicTagKey));
  const toggleTag = (tag: string) => {
    const key = publicTagKey(tag);
    if (selectedTagKeys.has(key)) update({ tags: tags.filter((value) => publicTagKey(value) !== key) });
    else if (tags.length < MAX_PUBLIC_TAGS) update({ tags: [...tags, tag] });
  };
  const [search, setSearch] = useState(sp.search);
  useEffect(() => setSearch(sp.search), [sp.search]);
  useEffect(() => { const timer = setTimeout(() => { if (search !== sp.search) void navigate({ search: prev => ({ ...prev, search, page: 0 }), replace: true }); }, 350); return () => clearTimeout(timer); }, [search, sp.search, navigate]);
  const [groupBy, setGroupBy] = useState<'nenhum' | 'area' | 'assunto' | 'instituicao' | 'ano'>('nenhum');
  const [editing, setEditing] = useState<PublicQuestion | 'new' | null>(null);
  const [round, setRound] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const filtersKey = JSON.stringify(sp);
  const list = questions;
    const PAGE = PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(bank.total / PAGE));
  const cur = Math.min(page, pages - 1);
  const paged = questions;
  useEffect(() => { if (bank.ready && !bank.isFetching && page >= pages) void navigate({ search: prev => ({ ...prev, page: pages - 1 }), replace: true }); }, [bank.ready, bank.isFetching, page, pages, navigate]);
  const handleShuffle = () => { setGroupBy('nenhum'); update({ sort: 'random', seed: crypto.randomUUID() }); };
  const go = (p: number) => { update({ page: Math.min(Math.max(p, 0), pages - 1) }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const metaValues = (kind: string) => [...new Set(bank.meta.filter(m => m.kind === kind && (kind !== 'subject' || !area.length || area.includes(m.parent))).map(m => m.value))].sort();
  const metaCounts = (kind: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const m of bank.meta) {
      if (m.kind !== kind) continue;
      if (kind === 'subject' && area.length && !area.includes(m.parent)) continue;
      out[m.value] = (out[m.value] ?? 0) + Number(m.n);
    }
    return out;
  };
  const pager = pages > 1 && <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
    <Button variant="outline" size="sm" disabled={cur === 0 || bank.isFetching} onClick={() => go(cur - 1)}>← Anterior</Button>
    <label className="flex items-center gap-2">Página <input aria-label="Página" type="number" min={1} max={pages} value={cur + 1} className="tag-input w-20" onChange={e => go(Number(e.target.value) - 1)} /> de {pages}</label>
    <Button variant="outline" size="sm" disabled={cur >= pages - 1 || bank.isFetching} onClick={() => go(cur + 1)}>Próxima →</Button>
    <span className="text-muted-foreground">{bank.total.toLocaleString('pt-BR')} questões</span>
  </div>;

  const groups = useMemo(() => {
    if (groupBy === "nenhum") return [["Todas", paged]] as [string, typeof paged][];
    const m = new Map<string, typeof paged>();
    paged.forEach((q) => {
      const k = groupBy === "area" ? q.area : groupBy === "assunto" ? q.subject : groupBy === "instituicao" ? (q.instituicao ?? "Sem instituição") : (q.ano ? String(q.ano) : "Sem ano");
      m.set(k, [...(m.get(k) ?? []), q]);
    });
    return [...m.entries()].sort((a, b) => groupBy === "ano" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
  }, [paged, groupBy]);

  const right = bank.stats?.right ?? 0;
  const done = bank.stats?.done ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Banco Público</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && <button className="btn-primary" onClick={() => setEditing("new")}>Adicionar questão</button>}
          {isAdmin && <DuplicateChecker onDone={() => setRound((r) => r + 1)} />}
          {done > 0 && <button className="chip" onClick={() => { if (confirm("Apagar todo o seu progresso no banco público?")) { void bank.reset(); setRound((r) => r + 1); } }}>Resetar progresso</button>}
        </div>
      </div>

      <dl className="paper-card grid grid-cols-3 divide-x divide-border py-3 tabular-nums">
        {[
          ["Questões", bank.stats?.total ?? bank.total],
          ["Respondidas", done],
          ["Acertos", right],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 px-3 sm:px-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-display text-xl">
              {typeof value === "number" ? value.toLocaleString("pt-BR") : value}
            </dd>
          </div>
        ))}
      </dl>

      {isAdmin && <JsonImporter publicTags title="Importar JSON no Banco Público" existing={questions} onImport={async (items) => { await bank.saveMany(items.map((q) => ({ ...q, images: q.images ?? [] }))); }} />}
      {editing === "new" && <PublicForm q={null} onClose={() => setEditing(null)} onSave={bank.save} />}

      <FilterPanel className="paper-card grid gap-3 p-4" active={area.length + tipo.length + subject.length + banca.length + ano.length + tags.length + (status !== STATUS[0] ? 1 : 0)}
        top={
          <label className="block text-sm text-muted-foreground">
            Buscar questões
            <input
              className="field mt-1 block"
              placeholder="Buscar no enunciado…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        }
      >
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Área</p>
          <SubjectFilter subjects={metaValues("area")} multi={area} counts={metaCounts("area")} onChange={(v) => { toggleField("area", v); }} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Tipo</p>
          <SubjectFilter subjects={QTYPES} multi={tipo.map(t => Object.entries(TIPO_DB).find(([, v]) => v === t)?.[0] ?? t)} onChange={v => toggleField("tipo", TIPO_DB[v as keyof typeof TIPO_DB] ?? v)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Assunto</p>
          <SubjectFilter subjects={metaValues("subject")} multi={subject} counts={metaCounts("subject")} onChange={v => toggleField("subject", v)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Instituição</p>
          <SubjectFilter subjects={metaValues("institution")} multi={banca} counts={metaCounts("institution")} onChange={v => toggleField("banca", v)} />
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">Ano</p>
          <SubjectFilter subjects={metaValues("ano").reverse()} multi={ano} counts={metaCounts("ano")} onChange={v => toggleField("ano", v)} />
        </div>
        <PublicTagPicker tags={tags} onChange={(tags) => update({ tags })} areas={area} subjects={subject} />
        <div className="flex flex-wrap gap-2">
          {STATUS.map((s) => <button key={s} className={cn("chip", status === s && "chip-active")} onClick={() => update({ status: s })}>{s}</button>)}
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
          <select className="chip bg-background" value={sort} onChange={(e) => { if (e.target.value === 'random') handleShuffle(); else update({ sort: e.target.value as keyof typeof PSORTS }); }}>
            {Object.entries(PSORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="random">Aleatória</option>
          </select>
        </label>
      </FilterPanel>
      <Button variant="outline" size="sm" onClick={handleShuffle} disabled={list.length < 2} aria-label="Embaralhar questões" title="Embaralhar questões"><Shuffle /><span>Embaralhar</span></Button>

      {isAdmin && sel.size > 0 && <PublicBulkBar ids={[...sel]} total={list.length} onAll={() => setSel(new Set(list.map((q) => q.id)))} onDone={() => setSel(new Set())} update={bank.updateMany} remove={bank.removeMany} />}

      {bank.error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive bg-destructive-soft p-4 text-destructive"
        >
          <span>{bank.error.message}</span>
          <Button variant="outline" onClick={() => void bank.retry()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {bank.isFetching && bank.ready && <p role="status" className="text-sm text-muted-foreground">Atualizando…</p>}
      {!bank.ready && !bank.error && <p role="status" className="status-panel">Carregando questões…</p>}
      {bank.ready && list.length === 0 && !bank.error && <p className="status-panel">Nenhuma questão encontrada.</p>}
      {bank.ready && list.length > 0 && (() => {
        let n = cur * PAGE;
        return (
          <>
            {pager}
            {groups.map(([name, qs]) => (
              <details key={name} open className="group-section mx-auto max-w-3xl">
                {groupBy !== "nenhum" && (
                  <summary className="group-summary">
                    <span className="font-display text-2xl">{name}</span>
                    <span className="text-sm text-muted-foreground">
                      {qs.length} {qs.length === 1 ? "questão" : "questões"} · {qs.filter((q) => attempts[q.id]?.correct).length} acertos
                    </span>
                  </summary>
                )}
                <SwipeList className="mt-4 space-y-6" offset={n} grandTotal={bank.total} resetKey={`${cur}-${groupBy}-${sort}-${filtersKey}`} {...(groupBy === "nenhum" ? { page: cur, totalPages: pages, onNextPage: () => go(cur + 1), onPrevPage: () => go(cur - 1) } : {})}>
                  {qs.map((q) => renderQuestion(q, ++n))}
                </SwipeList>
              </details>
            ))}
            {pager}
          </>
        );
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
              {q.tags.map((tag) => {
                const key = publicTagKey(tag);
                const active = selectedTagKeys.has(key);
                return (
                  <button
                    key={key}
                    type="button"
                    className={cn("chip max-w-full break-all text-left", active && "chip-active")}
                    aria-pressed={active}
                    disabled={!active && tags.length >= MAX_PUBLIC_TAGS}
                    onClick={() => toggleTag(tag)}
                  >
                    {tag}
                  </button>
                );
              })}
          {a && (
            <span className={cn("tag", a.correct ? "text-success" : "text-destructive")}>
              {a.correct ? "✓ Acertou" : "✗ Errou"}
            </span>
          )}
          {a && (
            <button
              className="text-primary-text underline"
              onClick={() => {
                void bank.reset([q.id]);
                setRound((r) => r + 1);
              }}
            >
              Refazer
            </button>
          )}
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
  const [editedTags, setTags] = useState<string[]>();
  const tags = editedTags ?? q?.tags ?? [];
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
        options: built.options, images, ...(editedTags === undefined ? {} : { tags: editedTags }),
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
      <PublicTagPicker tags={tags} onChange={setTags} editable disabled={busy} />
      <textarea className={inp} rows={4} placeholder="Enunciado *" value={f.statement} onChange={(e) => setF({ ...f, statement: e.target.value })} />
      <InsertTableButton onInsert={(t) => setF((x) => ({ ...x, statement: x.statement + t }))} />
      <div><p className="mb-1 text-xs text-muted-foreground">Imagens</p><ImagePicker images={images} onChange={setImages} /></div>
      <TypeFields tipo={tipo} onTipo={setTipo} texts={texts} onTexts={setTexts} answer={answer} onAnswer={setAnswer} />
      <textarea className={inp} rows={3} placeholder={tipo === "Discursivas" ? "Resposta modelo" : "Comentário/explicação (opcional)"} value={f.explanation} onChange={(e) => setF({ ...f, explanation: e.target.value })} />
      <InsertTableButton onInsert={(t) => setF((x) => ({ ...x, explanation: x.explanation + t }))} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? "Salvando…" : "Salvar"}</button>
        <button className="chip" onClick={onClose}>Cancelar</button>
        <button className="chip" onClick={() => setCard((v) => !v)}>Gerar flashcard</button>
      </div>
      {card && <QuestionToCard src={{ images, area: f.area, subject: f.subject, statement: f.statement, explanation: f.explanation, ...(() => { const b = buildOptions(tipo, texts, answer); return { options: b.options, answer: b.answer ?? "" }; })() }} onClose={() => setCard(false)} />}
    </div>
  );
}
