import { useEffect, useMemo, useState } from "react";
import { Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useStore, type Question, type Attempt } from "@/lib/store";
import { useFlashcards } from "@/lib/flashcards";
import { cn } from "@/lib/utils";

type Cfg = { q: number; made: number; studied: number; target: string; exam: string; planned: string[] };
const KEY = "painel-plan";
const DEF: Cfg = { q: 30, made: 10, studied: 20, target: "", exam: "", planned: [] };
const dk = (t: number | Date) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function PainelHome({ questions, attempts }: { questions: Question[]; attempts: Record<string, Attempt> }) {
  const { displayName } = useStore();
  const { cards } = useFlashcards();
  const [cfg, setCfg] = useState<Cfg>(DEF);
  const [edit, setEdit] = useState(false);
  const [reviews, setReviews] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { try { setCfg({ ...DEF, ...JSON.parse(localStorage.getItem(KEY) || "{}") }); } catch { /* */ } }, []);
  useEffect(() => {
    const since = new Date(Date.now() - 400 * 864e5).toISOString();
    supabase.from("flashcard_reviews").select("reviewed_at").gte("reviewed_at", since).limit(5000)
      .then(({ data }) => setReviews((data ?? []).map((r) => r.reviewed_at)));
  }, []);
  const save = (p: Partial<Cfg>) => { const n = { ...cfg, ...p }; setCfg(n); localStorage.setItem(KEY, JSON.stringify(n)); };

  const days = useMemo(() => {
    const m = new Map<string, { q: number; ok: number; made: number; st: number }>();
    const g = (k: string) => m.get(k) ?? (m.set(k, { q: 0, ok: 0, made: 0, st: 0 }), m.get(k)!);
    for (const q of questions) for (const h of attempts[q.id]?.hist ?? (attempts[q.id] ? [{ at: attempts[q.id]!.at, c: attempts[q.id]!.correct }] : [])) { const d = g(dk(h.at)); d.q++; if (h.c) d.ok++; }
    for (const c of cards) g(dk(new Date(c.created_at))).made++;
    for (const r of reviews) g(dk(new Date(r))).st++;
    return m;
  }, [questions, attempts, cards, reviews]);
  const pts = (d?: { q: number; ok: number; made: number; st: number }) => d ? d.q + d.ok + d.made + d.st : 0;
  const today = dk(Date.now());
  const t = days.get(today) ?? { q: 0, ok: 0, made: 0, st: 0 };
  let total = 0, best = 0; days.forEach((d) => { const p = pts(d); total += p; best = Math.max(best, p); });

  const end = cfg.exam ? new Date(cfg.exam + "T00:00") : new Date(Date.now() + 44 * 7 * 864e5);
  const left = cfg.exam ? Math.ceil((end.getTime() - Date.now()) / 864e5) : null;
  const lvl = (p: number) => (p === 0 ? 0 : p < 10 ? 1 : p < 30 ? 2 : p < 60 ? 3 : 4);
  const togglePlan = (k: string) => save({ planned: cfg.planned.includes(k) ? cfg.planned.filter((x) => x !== k) : [...cfg.planned, k] });
  const name = displayName || "Estudante";

  const [open, setOpen] = useState(false);
  const [mo, setMo] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const first = (mo.getDay() + 6) % 7, dim = new Date(mo.getFullYear(), mo.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(first).fill(null), ...Array.from({ length: dim }, (_, i) => new Date(mo.getFullYear(), mo.getMonth(), i + 1))];
  const goals = [["Questões", t.q, cfg.q], ["Cards criados", t.made, cfg.made], ["Cards estudados", t.st, cfg.studied]] as const;

  return (
    <div className="space-y-3">
      <div className="paper-card p-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary font-display text-xl text-primary-foreground">{name[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">Hoje <b className="text-foreground">{pts(t)}</b> · Total <b className="text-foreground">{total}</b> · Melhor <b className="text-foreground">{best}</b></p>
          </div>
          <button aria-label="Configurar metas" onClick={() => setEdit(!edit)} className="shrink-0 p-2 text-muted-foreground hover:text-foreground"><Settings2 className="h-4 w-4" /></button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          {goals.map(([l, v, m]) => (
            <div key={l} className="min-w-0">
              <div className="flex justify-between gap-1 text-[11px] text-muted-foreground"><span className="truncate">{l}</span><span>{v}/{m}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, m ? (v / m) * 100 : 0)}%` }} /></div>
            </div>
          ))}
        </div>
        {edit && (
          <div className="mt-4 grid gap-3 rounded-md border border-border p-3 text-sm sm:grid-cols-3">
            {([["q", "Questões/dia"], ["made", "Flashcards criados/dia"], ["studied", "Flashcards estudados/dia"]] as const).map(([k, l]) => (
              <label key={k} className="space-y-1"><span className="text-xs text-muted-foreground">{l}</span>
                <input type="number" min={1} value={cfg[k]} onChange={(e) => save({ [k]: Math.max(1, +e.target.value) })} className="w-full rounded-md border border-input bg-background px-2 py-2 sm:py-1" /></label>
            ))}
            <label className="space-y-1 sm:col-span-2"><span className="text-xs text-muted-foreground">Prova-alvo (instituição · especialidade)</span>
              <input value={cfg.target} onChange={(e) => save({ target: e.target.value })} placeholder="Ex.: UFPE - Recife/PE · Clínica Médica" className="w-full rounded-md border border-input bg-background px-2 py-2 sm:py-1" /></label>
            <label className="space-y-1"><span className="text-xs text-muted-foreground">Data da prova</span>
              <input type="date" value={cfg.exam} onChange={(e) => save({ exam: e.target.value })} className="w-full rounded-md border border-input bg-background px-2 py-2 sm:py-1" /></label>
          </div>
        )}
      </div>

      <div className="paper-card">
        <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 p-4 text-left">
          <span className="font-medium">📅 Rumo à prova</span>
          <span className="truncate text-xs text-muted-foreground">{left !== null ? (left >= 0 ? `Faltam ${left} dias` : "Prova realizada") : cfg.target || "Calendário e planejamento"} {open ? "▲" : "▼"}</span>
        </button>
        {open && (
          <div className="px-4 pb-4">
            <div className="mb-2 flex items-center justify-between">
              <button className="chip" aria-label="Mês anterior" onClick={() => setMo(new Date(mo.getFullYear(), mo.getMonth() - 1, 1))}>‹</button>
              <span className="text-sm font-medium capitalize">{mo.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
              <button className="chip" aria-label="Próximo mês" onClick={() => setMo(new Date(mo.getFullYear(), mo.getMonth() + 1, 1))}>›</button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">{["S", "T", "Q", "Q", "S", "S", "D"].map((d, i) => <span key={i}>{d}</span>)}</div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((d, i) => {
                if (!d) return <span key={i} />;
                const k = dk(d), p = pts(days.get(k)), plan = cfg.planned.includes(k), isExam = k === cfg.exam;
                return (
                  <button key={k} onClick={() => setSel(k)}
                    className={cn("aspect-square min-w-0 rounded-md border border-border text-[11px]", `heat-${lvl(p)}`, sel === k && "ring-2 ring-primary", k === today && "ring-1 ring-foreground", plan && "heat-plan", isExam && "heat-exam")}>{d.getDate()}</button>
                );
              })}
            </div>
            {sel && (() => { const i = days.get(sel), fut = sel > today, d = new Date(sel + "T00:00"); return (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
                <div className="min-w-0"><p className="font-medium capitalize">{d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" })}{sel === cfg.exam && " · Prova"}</p>
                  <p className="text-xs text-muted-foreground">{i ? `${i.q} questões (${i.ok} certas) · ${i.st} revisões · ${i.made} cards` : "Sem atividade"}</p></div>
                {fut && <button className={cn("chip", cfg.planned.includes(sel) && "chip-active")} onClick={() => togglePlan(sel)}>{cfg.planned.includes(sel) ? "Planejado ✓" : "Planejar estudo"}</button>}
              </div>); })()}
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
              Menos {[0, 1, 2, 3, 4].map((l) => <span key={l} className={cn("h-3 w-3 rounded-[3px] border border-border", `heat-${l}`)} />)} Mais
              <span className="ml-2 h-3 w-3 rounded-[3px] border border-border heat-plan" /> Planejado
              <span className="ml-2 h-3 w-3 rounded-[3px] heat-exam" /> Prova
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
