import { useEffect, useMemo, useRef, useState } from "react";
import { Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useStore, type Question, type Attempt } from "@/lib/store";
import { useFlashcards } from "@/lib/flashcards";
import { cn } from "@/lib/utils";

type Cfg = { q: number; made: number; studied: number; target: string; exam: string; planned: string[] };
const KEY = "painel-plan";
const DEF: Cfg = { q: 30, made: 10, studied: 20, target: "", exam: "", planned: [] };
const dk = (t: number | Date) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function Ring({ v, max, label, size = 104 }: { v: number; max: number; label: string; size?: number }) {
  const r = size / 2 - 8, c = 2 * Math.PI * r, p = Math.min(1, max ? v / max : 0);
  return (
    <div className="flex flex-col items-center gap-2">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-[76px] w-[76px] -rotate-90 sm:h-[104px] sm:w-[104px]">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={8} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--primary)" strokeWidth={8} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="rotate-90 fill-foreground text-xl font-bold" style={{ transformOrigin: "center" }}>{v}</text>
      </svg>
      <span className="text-center text-[11px] leading-tight text-muted-foreground sm:text-xs">{label} <span className="opacity-60">/ {max}</span></span>
    </div>
  );
}

export function PainelHome({ questions, attempts }: { questions: Question[]; attempts: Record<string, Attempt> }) {
  const { displayName } = useStore();
  const { cards } = useFlashcards();
  const [cfg, setCfg] = useState<Cfg>(DEF);
  const [edit, setEdit] = useState(false);
  const [reviews, setReviews] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const calRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = calRef.current?.querySelector("[data-today]") as HTMLElement | null; const box = calRef.current; if (el && box) box.scrollLeft = el.offsetLeft - box.clientWidth / 3; }, [cfg.exam]);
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
  const goalPct = Math.min(1, (Math.min(t.q / (cfg.q || 1), 1) + Math.min(t.made / (cfg.made || 1), 1) + Math.min(t.st / (cfg.studied || 1), 1)) / 3);

  // calendar: from start of this week -8 weeks to exam (or +44 weeks)
  const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - start.getDay() - 7 * 8);
  const end = cfg.exam ? new Date(cfg.exam + "T00:00") : new Date(Date.now() + 44 * 7 * 864e5);
  const weeks: Date[][] = [];
  for (let d = new Date(start); d <= end || weeks.length < 12; ) { const w: Date[] = []; for (let i = 0; i < 7; i++) { w.push(new Date(d)); d.setDate(d.getDate() + 1); } weeks.push(w); if (weeks.length > 60) break; }
  const left = cfg.exam ? Math.ceil((end.getTime() - Date.now()) / 864e5) : null;
  const lvl = (p: number) => (p === 0 ? 0 : p < 10 ? 1 : p < 30 ? 2 : p < 60 ? 3 : 4);
  const togglePlan = (k: string) => save({ planned: cfg.planned.includes(k) ? cfg.planned.filter((x) => x !== k) : [...cfg.planned, k] });
  const name = displayName || "Estudante";
  const dateStr = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="grid gap-5 md:grid-cols-[240px_1fr]">
      <div className="paper-card flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-5">
          <span className="text-sm font-medium">{name}</span>
          <button aria-label="Configurar metas" onClick={() => setEdit(!edit)} className="text-muted-foreground hover:text-foreground"><Settings2 className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 px-5 pb-5 md:flex md:flex-col md:gap-3 md:pb-6">
          <div className="relative grid h-16 w-16 shrink-0 place-items-center md:h-32 md:w-32">
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 128 128"><circle cx="64" cy="64" r="60" fill="none" stroke="var(--muted)" strokeWidth="6" /><circle cx="64" cy="64" r="60" fill="none" stroke="var(--primary)" strokeWidth="6" strokeLinecap="round" strokeDasharray={377} strokeDashoffset={377 * (1 - goalPct)} /></svg>
            <div className="grid h-[52px] w-[52px] md:h-24 md:w-24 place-items-center rounded-full bg-primary font-display text-2xl md:text-5xl text-primary-foreground">{name[0]?.toUpperCase()}</div>
          </div>
          <div className="min-w-0 md:text-center"><p className="font-display text-4xl md:text-5xl">{pts(t)}</p>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Pontos hoje</p></div>
        </div>
        <div className="mt-auto space-y-3 bg-muted/40 p-4 text-center md:p-5">
          <div className="flex items-baseline justify-between"><span className="text-xs font-semibold uppercase tracking-widest">Pontos no total</span><span className="font-display text-3xl">{total}</span></div>
          <p className="border-t border-border pt-3 text-xs">Melhor dia: <b>{best}</b></p>
          <p className="text-xs text-muted-foreground">{cfg.target || "Defina sua prova-alvo na engrenagem"}</p>
        </div>
      </div>

      <div className="space-y-5">
        <div className="paper-card p-4 sm:p-5">
          <h2 className="font-display text-2xl">Metas de hoje</h2>
          <p className="text-sm capitalize text-muted-foreground">{dateStr}</p>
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
          <div className="mt-5 grid grid-cols-3 gap-1 sm:gap-2">
            <Ring v={t.made} max={cfg.made} label="Flashcards criados" />
            <Ring v={t.q} max={cfg.q} label="Questões" />
            <Ring v={t.st} max={cfg.studied} label="Flashcards estudados" />
          </div>
        </div>

        <div className="paper-card p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl">Rumo à prova</h2>
            <span className="text-sm text-muted-foreground">{left !== null ? (left >= 0 ? `Faltam ${left} dias` : "Prova realizada") : "Defina a data da prova na engrenagem"}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Toque em um dia para ver o resumo ou planejar estudo.</p>
          <div ref={calRef} className="mt-4 overflow-x-auto pb-2">
            <div className="flex gap-[3px]">
              <div className="mr-1 grid grid-rows-7 gap-[3px] pt-4 text-[10px] text-muted-foreground">{["", "seg", "", "qua", "", "sex", ""].map((d, i) => <span key={i} className="h-4 leading-4 sm:h-3 sm:leading-3">{d}</span>)}</div>
              {weeks.map((w, wi) => (
                <div key={wi} className="flex flex-col gap-[3px]">
                  <span className="h-4 text-[10px] text-muted-foreground">{w[0]!.getDate() <= 7 ? w[0]!.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") : ""}</span>
                  {w.map((d) => {
                    const k = dk(d), p = pts(days.get(k)), fut = k > today, plan = cfg.planned.includes(k), isExam = k === cfg.exam;
                    const info = days.get(k);
                    return (
                      <button key={k} data-today={k === today ? "" : undefined} onClick={() => setSel(k)}
                        title={`${d.toLocaleDateString("pt-BR")}${info ? ` · ${info.q} questões (${info.ok} certas) · ${info.st} revisões · ${info.made} cards` : ""}${plan ? " · planejado" : ""}${isExam ? " · PROVA" : ""}`}
                        className={cn("h-4 w-4 rounded-[3px] border border-border sm:h-3 sm:w-3", `heat-${lvl(p)}`, sel === k && "ring-2 ring-primary", k === today && "ring-1 ring-foreground", plan && "heat-plan", isExam && "heat-exam", fut && "cursor-pointer hover:border-foreground")} />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          {sel && (() => { const i = days.get(sel), fut = sel > today, d = new Date(sel + "T00:00"); return (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
              <div className="min-w-0"><p className="font-medium capitalize">{d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" })}{sel === cfg.exam && " · Prova"}</p>
                <p className="text-xs text-muted-foreground">{i ? `${i.q} questões (${i.ok} certas) · ${i.st} revisões · ${i.made} cards` : "Sem atividade"}</p></div>
              {fut && <button className={cn("chip", cfg.planned.includes(sel) && "chip-active")} onClick={() => togglePlan(sel)}>{cfg.planned.includes(sel) ? "Planejado ✓" : "Planejar estudo"}</button>}
            </div>); })()}
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
            Menos {[0, 1, 2, 3, 4].map((l) => <span key={l} className={cn("h-3 w-3 rounded-[3px] border border-border", `heat-${l}`)} />)} Mais
            <span className="ml-3 h-3 w-3 rounded-[3px] border border-border heat-plan" /> Planejado
            <span className="ml-3 h-3 w-3 rounded-[3px] heat-exam" /> Prova
          </div>
        </div>
      </div>
    </div>
  );
}
