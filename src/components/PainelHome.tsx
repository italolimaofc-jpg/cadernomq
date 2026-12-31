import { LoadingLine } from "@/components/ui/skeleton";
import { isNativeShell } from "@/lib/platform";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Question, Attempt } from "@/lib/store";
import { useAccountProfile } from "@/lib/account";
import { useFlashcards } from "@/lib/flashcards";
import { usePublicStats } from "@/lib/public-bank";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { PANEL_PLAN_KEY, PANEL_PLAN_EVENT, PLAN_DEFAULT, addPlannedExam, readPanelPlan, updatePanelPlan, type PanelPlan } from "@/lib/exam-checklists";

const dk = (t: number | Date) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function PainelHome({ questions, attempts, owner, calendarAside }: { questions: Question[]; attempts: Record<string, Attempt>; owner?: string; calendarAside?: ReactNode }) {
  const { data: displayName } = useAccountProfile();
  const publicStats = usePublicStats();
  const { overview: cards, ready: cardsReady, loadError } = useFlashcards("overview");
  const [cfg, setCfg] = useState<PanelPlan>(PLAN_DEFAULT);
  const [edit, setEdit] = useState(false);
  const [reviewState, setReviewState] = useState<"pending" | "done" | "error">("pending");
  const [reviews, setReviews] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    const load = () => { try { setCfg(readPanelPlan(localStorage)); } catch { /* Preserve current view. */ } };
    const onStorage = (event: StorageEvent) => { if (event.key === PANEL_PLAN_KEY || event.key === null) load(); };
    load();
    window.addEventListener(PANEL_PLAN_EVENT, load);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PANEL_PLAN_EVENT, load);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  useEffect(() => {
    const since = new Date(Date.now() - 400 * 864e5).toISOString();
    supabase.from("flashcard_reviews").select("reviewed_at").gte("reviewed_at", since).limit(5000)
      .then(({ data, error }) => {
        setReviews((data ?? []).map((r) => r.reviewed_at));
        setReviewState(error ? "error" : "done");
      }, () => setReviewState("error"));
  }, []);
  const save = (change: Parameters<typeof updatePanelPlan>[0]) => {
    try { setCfg(updatePanelPlan(change)); } catch { toast.error("Não foi possível salvar neste aparelho."); }
  };

  const days = useMemo(() => {
    const m = new Map<string, { q: number; ok: number; made: number; st: number }>();
    const g = (k: string) => m.get(k) ?? (m.set(k, { q: 0, ok: 0, made: 0, st: 0 }), m.get(k)!);
    for (const q of questions) for (const h of attempts[q.id]?.hist ?? (attempts[q.id] ? [{ at: attempts[q.id]!.at, c: attempts[q.id]!.correct }] : [])) { const d = g(dk(h.at)); d.q++; if (h.c) d.ok++; }
    for (const day of publicStats.data?.activity ?? []) { const d = g(day.date); d.q += day.total; d.ok += day.right; }
    for (const c of cards) g(dk(new Date(c.created_at))).made++;
    for (const r of reviews) g(dk(new Date(r))).st++;
    return m;
  }, [questions, attempts, cards, reviews, publicStats.data]);
  const pts = (d?: { q: number; ok: number; made: number; st: number }) => d ? d.q + d.ok + d.made + d.st : 0;
  const today = dk(Date.now());
  const t = days.get(today) ?? { q: 0, ok: 0, made: 0, st: 0 };
  let total = 0, best = 0; days.forEach((d) => { const p = pts(d); total += p; best = Math.max(best, p); });

  const exams = [...cfg.exams].filter((e) => e.date && (!e.owner || e.owner === owner)).sort((a, b) => a.date.localeCompare(b.date));
  const nextEx = exams.find((e) => e.date >= dk(Date.now()));
  const left = nextEx ? Math.ceil((new Date(nextEx.date + "T00:00").getTime() - Date.now()) / 864e5) : null;
  const examOn = (k: string) => exams.filter((e) => e.date === k);
  const [nm, setNm] = useState(""); const [dt, setDt] = useState("");
  const addExam = () => {
    if (!owner) return;
    try { addPlannedExam(owner, nm, dt); setNm(""); setDt(""); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível cadastrar a prova."); }
  };
  const delExam = (id: string) => save((current) => ({ exams: current.exams.filter((e) => e.id !== id || (!!e.owner && e.owner !== owner)), exam: "", target: "" }));
  const lvl = (p: number) => (p === 0 ? 0 : p < 10 ? 1 : p < 30 ? 2 : p < 60 ? 3 : 4);
  const togglePlan = (k: string) => save((current) => ({ planned: current.planned.includes(k) ? current.planned.filter((x) => x !== k) : [...current.planned, k] }));
  const name = displayName || "Estudante";

  const [open, setOpen] = useState(!isNativeShell);
  const [mo, setMo] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const first = (mo.getDay() + 6) % 7, dim = new Date(mo.getFullYear(), mo.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(first).fill(null), ...Array.from({ length: dim }, (_, i) => new Date(mo.getFullYear(), mo.getMonth(), i + 1))];
  const pending = publicStats.isLoading || (!cardsReady && !loadError) || reviewState === "pending";
  const partial = (publicStats.isError && !publicStats.data) || loadError || reviewState === "error";
  const goals = [["Questões", t.q, cfg.q], ["Cards criados", t.made, cfg.made], ["Cards estudados", t.st, cfg.studied]] as const;

  return (
    <div className="space-y-3">
      <div className={cn("paper-card study-progress-spotlight p-4 sm:p-5", calendarAside && "editorial-planning-progress")}>
        <div className="flex items-center gap-3.5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-wine font-display text-xl text-primary-foreground">
            {name[0]?.toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-primary-text">Progresso de estudo</p>
            <p className="truncate font-display text-xl font-semibold leading-tight">{name}</p>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
              {pending ? <LoadingLine label="Carregando progresso…" /> : <>
              <span>Hoje <b className="text-foreground">{pts(t)}</b></span>
              <span>Total <b className="text-foreground">{total}</b></span>
              <span>Melhor <b className="text-foreground">{best}</b></span></>}
            </p>
          </div>
          <button type="button" aria-label="Configurar metas" aria-expanded={edit} onClick={() => setEdit(!edit)}
            className="grid size-11 shrink-0 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:border-ring hover:text-foreground">
            <Settings2 aria-hidden="true" className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-x-2 border-t border-border pt-3 sm:gap-x-4">
          {goals.map(([l, v, m]) => (
            <div key={l} className="min-w-0">
              <div className="grid min-h-9 content-end gap-0.5 text-xs text-muted-foreground sm:flex sm:min-h-0 sm:flex-wrap sm:justify-between sm:gap-x-2">
                <span className="[overflow-wrap:anywhere]">{l}</span><span className="tabular-nums text-foreground">{pending ? <LoadingLine label="Carregando meta…" className="w-10"/> : <>{v}/{m}</>}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, m ? (v / m) * 100 : 0)}%` }} /></div>
            </div>
          ))}
        </div>
        {partial && <p role="alert" className="mt-2 text-xs">Parte da atividade de estudo está indisponível.</p>}
        {edit && (
          <div data-caderno-update-block className="mt-4 grid gap-3 rounded-md border border-border p-3 text-sm sm:grid-cols-3">
            {([["q", "Questões/dia"], ["made", "Flashcards criados/dia"], ["studied", "Flashcards estudados/dia"]] as const).map(([k, l]) => (
              <label key={k} className="space-y-1"><span className="text-xs text-muted-foreground">{l}</span>
                <input type="number" min={1} value={cfg[k]} onChange={(e) => save(() => ({ [k]: Math.max(1, +e.target.value) }))} className="w-full rounded-md border border-input bg-background px-2 py-2 sm:py-1" /></label>
            ))}
            <div className="space-y-2 sm:col-span-3">
              <span className="text-xs text-muted-foreground">Minhas provas e avaliações</span>
              {exams.map((e) => (
                <div key={e.id} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  <span className="text-xs text-muted-foreground">{new Date(e.date + "T00:00").toLocaleDateString("pt-BR")}</span>
                  <button
                    aria-label="Remover prova"
                    onClick={() => delExam(e.id)}
                    className="px-1 text-muted-foreground hover:text-primary-text"
                  >
                    ✕
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <input value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Ex.: P1 de Farmacologia, ENEM, Concurso…" className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-2 sm:py-1" />
                <input type="date" value={dt} onChange={(e) => setDt(e.target.value)} className="rounded-md border border-input bg-background px-2 py-2 sm:py-1" />
                <button className="chip chip-active" onClick={addExam} disabled={!owner || !nm.trim() || !dt}>+ Adicionar</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className={cn("min-w-0", calendarAside && "planning-layout grid gap-4 lg:grid-cols-2 lg:items-stretch")}>
      <div className={isNativeShell ? "paper-card" : calendarAside ? "planning-card min-w-0" : "min-w-0 border-t border-border pt-4"}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={isNativeShell ? "flex w-full items-center justify-between gap-2 p-4 text-left" : calendarAside ? "planning-card-heading min-h-11 w-full text-left" : "flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left"}>
          {isNativeShell ? <span className="font-medium">📅 Rumo à prova</span> : <span className="flex min-w-0 items-center gap-3 font-display text-lg font-semibold"><img src="/editorial/a2/calendario.svg" width={52} height={52} className="editorial-inline-art shrink-0" alt="" /><span className="min-w-0"><span className="block">Próxima prova</span>{calendarAside&&<span className="mt-1 block break-words font-body text-xs font-normal text-muted-foreground">{nextEx?`${nextEx.name} · ${new Date(nextEx.date+"T00:00").toLocaleDateString("pt-BR")}`:"Calendário e planejamento"}</span>}</span></span>}
          {calendarAside ? <span className="flex shrink-0 items-center gap-2">{nextEx&&<span className="rounded-full border border-[var(--wine-light)] bg-[var(--brand-wine)] px-2.5 py-1 text-xs font-medium text-primary-text">{left===0?"Hoje":`${left} dias`}</span>}<span className="text-xs text-muted-foreground" aria-hidden="true">{open?"▴":"▾"}</span></span>:<span className="truncate text-xs text-muted-foreground">{nextEx ? `${nextEx.name}: ${left===0?"hoje":`faltam ${left} dias`}${exams.length>1?` · ${exams.length} provas`:""}` : "Calendário e planejamento"} {open ? "▲" : "▼"}</span>}
        </button>
        {open && (
          <div className={isNativeShell ? "px-4 pb-4" : calendarAside ? "planning-card-content min-w-0" : "mx-auto w-full max-w-[28rem] pt-2"}>
            <div className="mb-2 flex items-center justify-between">
              <button className="chip" aria-label="Mês anterior" onClick={() => setMo(new Date(mo.getFullYear(), mo.getMonth() - 1, 1))}>‹</button>
              <span className="text-sm font-medium capitalize">{mo.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
              <button className="chip" aria-label="Próximo mês" onClick={() => setMo(new Date(mo.getFullYear(), mo.getMonth() + 1, 1))}>›</button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">{["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <span key={i}>{d}</span>)}</div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((d, i) => {
                if (!d) return <span key={i} />;
                const k = dk(d), p = pts(days.get(k)), plan = cfg.planned.includes(k), isExam = examOn(k).length > 0;
                return (
                  <button key={k} onClick={() => setSel(k)}
                    className={cn(
                      calendarAside ? "planning-calendar-day w-full min-w-0 rounded-lg border border-border text-sm" : "aspect-square w-full min-w-0 rounded-md border border-border text-[11px]",
                      `heat-${lvl(p)}`,
                      sel === k && "ring-2 ring-ring",
                      k === today && "ring-1 ring-ring",
                      plan && "heat-plan",
                      isExam && "heat-exam",
                      "relative",
                    )}
                  >
                    {d.getDate()}
                    {p > 0 && !isExam && (
                      <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-success" />
                    )}
                  </button>
                );
              })}
            </div>
            {calendarAside&&!sel&&<div className="mt-3 rounded-lg border border-border bg-[var(--canvas-inset)] px-3 py-2 text-xs text-muted-foreground"><p className="font-medium text-foreground">Selecione um dia do calendário</p><p className="mt-1">Veja a atividade, as provas e o planejamento.</p></div>}
            {sel && (() => { const i = days.get(sel), fut = sel > today, d = new Date(sel + "T00:00"); return (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
                <div className="min-w-0"><p className="font-medium capitalize">{d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" })}{examOn(sel).map((e) => ` · ${e.name}`).join("")}</p>
                  <p className="text-xs text-muted-foreground">{i ? `${i.q} questões (${i.ok} certas) · ${i.st} revisões · ${i.made} cards` : "Sem atividade"}</p>
                  {(() => { const nx = exams.find((e) => e.date > sel); if (!nx || (!i && !fut)) return null; const n = Math.round((new Date(nx.date + "T00:00").getTime() - d.getTime()) / 864e5); return <p className="text-xs text-success">{i ? "✓ Estudado · " : ""}{fut ? "faltarão" : "faltavam"} {n} {n === 1 ? "dia" : "dias"} para {nx.name}</p>; })()}</div>
                {fut && <button className={cn("chip", cfg.planned.includes(sel) && "chip-active")} onClick={() => togglePlan(sel)}>{cfg.planned.includes(sel) ? "Planejado ✓" : "Planejar estudo"}</button>}
              </div>); })()}
            {exams.some((e) => e.date >= today) && (
              <div className="mt-3 space-y-1 text-sm">
                <p className="text-xs text-muted-foreground">Próximas provas</p>
                {exams.filter((e) => e.date >= today).map((e) => (
                  <button key={e.id} onClick={() => { const d = new Date(e.date + "T00:00"); setMo(new Date(d.getFullYear(), d.getMonth(), 1)); setSel(e.date); }} className="flex w-full justify-between gap-2 rounded-md border border-border px-2 py-1.5 text-left">
                    <span className="truncate">{e.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{Math.ceil((new Date(e.date + "T00:00").getTime() - Date.now()) / 864e5)} dias</span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">Menos {[0, 1, 2, 3, 4].map((l) => <span key={l} className={cn("h-3 w-3 rounded-[3px] border border-border", `heat-${l}`)} />)} Mais</span>
              <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-[3px] border border-border heat-plan" /> Planejado</span>
              <span className="inline-flex items-center gap-1"><span className="h-3 w-3 rounded-[3px] heat-exam" /> Prova</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-success" /> Estudado</span>
            </div>
          </div>
        )}
      </div>
      {calendarAside}
      </div>
    </div>
  );
}
