import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, Cpu, Database, HardDrive, MemoryStick, RefreshCw, Server, Users, BookOpen, Layers, MessageCircle, Thermometer, Network, Wifi, ArrowDown, ArrowUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ServerAlertsSection } from "@/components/AdminServerAlerts";
import { accountQueryKey, useAdminRole } from "@/lib/account";
import { useSession } from "@/lib/store";

export const Route = createFileRoute("/monitoramento")({
  head: () => ({ meta: [{ title: "Monitoramento - Caderno" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: Monitoramento,
});

type ConnectionMetrics = {
  primary: "ethernet" | "wifi" | "other" | "none";
  ethernet_connected: boolean;
  wifi_connected: boolean;
  link_mbps: number | null;
  rx_mbps: number | null;
  tx_mbps: number | null;
};
type Metrics = {
  network?: ConnectionMetrics | null;
  cpu_temp_c?: number | null; cpu_temp_critical_c?: number | null; cpu_percent: number; logical_cpus: number; ram_total: number; ram_used: number; ram_available: number; ram_percent: number;
  swap_total: number; swap_used: number; disk_total: number; disk_available: number; disk_used: number; disk_percent: number;
  uptime_seconds: number; load_1: number; users_total: number; users_new_24h: number; active_15m: number; active_24h: number;
  questions: number; answers_24h: number; reviews_24h: number; messages_24h: number; db_bytes: number; db_connections: number; db_max_connections: number;
};
type Sample = { captured_at: string; metrics: Metrics };
type Point = { captured_at: string; cpu_percent: number; ram_percent: number; cpu_temp_c?: number | null };
type Payload = { latest: Sample | null; history: Point[] };
const keys: (keyof Metrics)[] = ["cpu_percent","logical_cpus","ram_total","ram_used","ram_available","ram_percent","swap_total","swap_used","disk_total","disk_available","disk_used","disk_percent","uptime_seconds","load_1","users_total","users_new_24h","active_15m","active_24h","questions","answers_24h","reviews_24h","messages_24h","db_bytes","db_connections","db_max_connections"];
const validNumber = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
const validTemperature = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= -20 && n <= 150;
const celsius = (n:number) => n.toLocaleString("pt-BR",{maximumFractionDigits:1})+" °C";
const validTime = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v));
function readConnection(value: unknown): ConnectionMetrics | null {
  if (!value || typeof value !== "object") return null;
  const n = value as Partial<Record<keyof ConnectionMetrics, unknown>>;
  if (n.primary !== "ethernet" && n.primary !== "wifi" && n.primary !== "other" && n.primary !== "none") return null;
  if (typeof n.ethernet_connected !== "boolean" || typeof n.wifi_connected !== "boolean") return null;
  const rate = (v: unknown) => typeof v === "number" && validNumber(v) ? v : null;
  const speed = rate(n.link_mbps);
  return {primary:n.primary, ethernet_connected:n.ethernet_connected, wifi_connected:n.wifi_connected,
    link_mbps:speed !== null && speed > 0 ? speed : null, rx_mbps:rate(n.rx_mbps), tx_mbps:rate(n.tx_mbps)};
}
export function readMonitorPayload(payload: unknown): Payload {
  if (!payload || typeof payload !== "object" || !("latest" in payload) || !("history" in payload)) throw new Error("Resposta inválida");
  const raw = payload as Payload;
  if (raw.latest !== null && (!raw.latest || !validTime(raw.latest.captured_at) || !raw.latest.metrics || keys.some((k) => !validNumber(raw.latest!.metrics[k])))) throw new Error("Amostra inválida");
  if (!Array.isArray(raw.history) || raw.history.some(p => !p || !validTime(p.captured_at) || !validNumber(p.cpu_percent) || !validNumber(p.ram_percent))) throw new Error("Histórico inválido");
  return {latest:raw.latest?{...raw.latest,metrics:{...raw.latest.metrics,network:readConnection(raw.latest.metrics.network),cpu_temp_c:validTemperature(raw.latest.metrics.cpu_temp_c)?raw.latest.metrics.cpu_temp_c:null,cpu_temp_critical_c:validTemperature(raw.latest.metrics.cpu_temp_critical_c)&&raw.latest.metrics.cpu_temp_critical_c>=50?raw.latest.metrics.cpu_temp_critical_c:null}}:null,history:raw.history.map(p=>({...p,cpu_temp_c:validTemperature(p.cpu_temp_c)?p.cpu_temp_c:null}))};
}
const fmt = (n: number) => new Intl.NumberFormat("pt-BR").format(n);
const pct = (n: number) => new Intl.NumberFormat("pt-BR",{ maximumFractionDigits: 1 }).format(n) + "%";
const bytes = (n: number) => n >= 1073741824 ? (n/1073741824).toLocaleString("pt-BR",{maximumFractionDigits:2})+" GiB" : (n/1048576).toLocaleString("pt-BR",{maximumFractionDigits:1})+" MiB";
const duration = (sec: number) => Math.floor(sec/86400)+"d "+Math.floor(sec%86400/3600)+"h "+Math.floor(sec%3600/60)+"min";
function Usage({ icon: Icon, label, value, detail, percent }: {icon: LucideIcon; label: string; value: string; detail: string; percent:number}) {
  const p=Math.min(100,Math.max(0,percent));
  const color = p >= 90 ? "bg-red-500" : p >= 75 ? "bg-amber-500" : "bg-primary";
  return <article className="paper-card space-y-3 p-4 sm:p-5">
    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><Icon size={18} aria-hidden="true" />{label}</div>
    <div className="flex items-baseline justify-between gap-2"><strong className="text-3xl font-semibold tabular-nums">{value}</strong><span className="text-xs text-muted-foreground">{pct(p)}</span></div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)} className="h-2 overflow-hidden rounded-full bg-muted"><div className={"h-full rounded-full transition-[width] duration-500 "+color} style={{width:p+"%"}} /></div>
    <p className="text-xs text-muted-foreground">{detail}</p>
  </article>;
}
function Stat({icon: Icon,label,value,detail}: {icon: LucideIcon; label:string;value:string;detail:string}) {
  return <article className="paper-card space-y-2 p-4"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon size={17} aria-hidden="true"/>{label}</div><strong className="block text-2xl font-semibold tabular-nums">{value}</strong><p className="text-xs text-muted-foreground">{detail}</p></article>;
}
function History({points,k,label}: {points:Point[];k:"cpu_percent"|"ram_percent";label:string}) {
  return <div className="min-w-0 space-y-2"><div className="flex items-center justify-between text-xs text-muted-foreground"><span>{label}</span><span>0–100%</span></div>
    <div className="flex h-24 items-end gap-0.5 rounded-md bg-muted/30 p-2" role="img" aria-label={label+": histórico da última hora, "+points.length+" amostras"}>
      {points.map(p=><div key={p.captured_at} title={new Date(p.captured_at).toLocaleTimeString("pt-BR")+" · "+pct(p[k])} className={"min-w-0 flex-1 rounded-t-sm "+(k==="cpu_percent"?"bg-primary":"bg-emerald-500/70")} style={{height:Math.max(2,Math.min(100,p[k]))+"%"}} />)}
    </div></div>;
}
function Temperature({value,critical}: {value:number|null|undefined;critical:number|null|undefined}) {
  const actual=validTemperature(value);
  const threshold=validTemperature(critical)?critical:null;
  const near=actual&&threshold!==null&&value>=threshold-10;
  return <article className="paper-card space-y-3 p-4 sm:p-5">
    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><Thermometer size={18} aria-hidden="true"/>Temperatura da CPU</div>
    <strong className={"block text-3xl font-semibold tabular-nums "+(near?"text-amber-500":"")}>{actual?celsius(value):"Indisponível"}</strong>
    <p className="text-xs text-muted-foreground">{actual?"Maior leitura dos sensores da CPU.":"Sensor sem leitura válida. A próxima coleta tentará novamente."}{actual&&threshold!==null?" Limite crítico do sensor: "+celsius(threshold)+".":""}</p>
    {near&&<p role="status" className="text-xs font-medium text-amber-500">Temperatura próxima do limite crítico.</p>}
  </article>;
}
function TemperatureHistory({points}: {points:Point[]}) {
  const observed=points.filter(p=>validTemperature(p.cpu_temp_c));
  if(!observed.length)return <div className="min-w-0 space-y-2"><div className="text-xs text-muted-foreground">Temperatura da CPU</div><p className="text-sm text-muted-foreground">Aguardando leituras de temperatura.</p></div>;
  const max=Math.max(100,Math.ceil(Math.max(...observed.map(p=>p.cpu_temp_c!))/10)*10);
  return <div className="min-w-0 space-y-2"><div className="flex items-center justify-between text-xs text-muted-foreground"><span>Temperatura da CPU</span><span>0–{max} °C</span></div>
    <div className="flex h-24 items-end gap-0.5 rounded-md bg-muted/30 p-2" role="img" aria-label={"Temperatura da CPU: histórico da última hora, "+observed.length+" amostras válidas"}>
      {points.map(p=>validTemperature(p.cpu_temp_c)?<div key={p.captured_at} title={new Date(p.captured_at).toLocaleTimeString("pt-BR")+" · "+celsius(p.cpu_temp_c)} className="min-w-0 flex-1 rounded-t-sm bg-amber-500/80" style={{height:Math.max(2,Math.min(100,p.cpu_temp_c/max*100))+"%"}}/>:<div key={p.captured_at} className="min-w-0 flex-1" title="Sem leitura"/>)}
    </div></div>;
}

const mbps = (n: number | null) => n === null ? "Sem leitura" : n.toLocaleString("pt-BR",{maximumFractionDigits:3})+" Mbps";
const linkSpeed = (n: number | null) => n === null ? "Sem leitura" : n >= 1000 ? (n/1000).toLocaleString("pt-BR",{maximumFractionDigits:2})+" Gbps" : mbps(n);
function Connection({network}: {network:ConnectionMetrics|null|undefined}) {
  const n=network;
  return <section aria-label="Conexão do servidor" className="space-y-3">
    <div><h2 className="font-semibold">Conexão do servidor</h2><p className="text-xs text-muted-foreground">Rede principal e tráfego medido na coleta de um minuto.</p></div>
    {!n ? <p className="paper-card p-4 text-sm text-muted-foreground">Aguardando dados de conexão.</p> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={n.primary==="wifi"?Wifi:Network} label="Conexão principal" value={n.primary==="ethernet"?"Ethernet":n.primary==="wifi"?"Wi-Fi":n.primary==="other"?"Outra rede":"Sem rota"} detail={"Ethernet: "+(n.ethernet_connected?"conectado":"desconectado")+" · Wi-Fi: "+(n.wifi_connected?"conectado":"desconectado")}/>
        <Stat icon={Network} label="Velocidade do link" value={linkSpeed(n.link_mbps)} detail="Velocidade negociada da rede cabeada, não da internet"/>
        <Stat icon={ArrowDown} label="Recebimento" value={mbps(n.rx_mbps)} detail="Tráfego recebido durante a amostra de 1 segundo"/>
        <Stat icon={ArrowUp} label="Envio" value={mbps(n.tx_mbps)} detail="Tráfego enviado durante a amostra de 1 segundo"/>
      </div>
      {n.primary==="wifi" && !n.ethernet_connected && <p role="status" className="text-xs text-amber-600">O servidor está usando o Wi-Fi; a conexão cabeada está sem sinal.</p>}
    </>}
  </section>;
}
export function Monitoramento() {
  const {data:isAdmin,isPending,isError}=useAdminRole();
  const { session, accountVersion }=useSession();
  const metrics=useQuery({queryKey:[...accountQueryKey(accountVersion),session?.user.id,"server-monitor"],enabled:!!session?.user.id && isAdmin===true && !isError,
    refetchInterval:60_000,refetchIntervalInBackground:false,staleTime:30_000,retry:false,gcTime:0,
    queryFn:async({signal})=>{const {data,error}=await supabase.rpc("admin_server_metrics").abortSignal(signal);if(error)throw Object.assign(new Error(error.message), { code: error.code });return readMonitorPayload(data);}
  });
  if(isPending) return <p role="status" className="py-16 text-center text-muted-foreground">Verificando acesso.</p>;
  if(isError || !isAdmin) return <p role="alert" className="py-16 text-center text-muted-foreground">Página disponível apenas para administradores.</p>;
  if ((metrics.error as (Error & { code?: string }) | null)?.code === '42501') return <p role="alert" className="py-16 text-center text-muted-foreground">Acesso restrito a administradores.</p>;
  const latest=metrics.data?.latest;
  const m=latest?.metrics;
  const stale=latest ? Date.now()-Date.parse(latest.captured_at)>180_000 : false;
  return <main className="space-y-6 pb-10" aria-label="Monitoramento administrativo">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><span className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground"><Server size={14}/> Administração</span><h1 className="page-title">Monitoramento</h1><p className="mt-1 text-sm text-muted-foreground">Saúde do servidor e atividade do Caderno. Acesso restrito.</p></div>
      <button type="button" className="chip flex items-center gap-2" disabled={metrics.isFetching} onClick={()=>void metrics.refetch()}><RefreshCw size={15} className={metrics.isFetching?"animate-spin":""}/> Atualizar</button>
    </header>
    {metrics.isError && <div role="alert" className="paper-card p-4 text-sm text-muted-foreground">Não foi possível obter as métricas atuais. {latest?"A última amostra permanece exibida abaixo.":"Tente atualizar."}</div>}
    {metrics.isPending && <div role="status" className="paper-card p-6 text-sm text-muted-foreground">Carregando amostra do servidor…</div>}
    {!m && !metrics.isPending && !metrics.isError && <div role="status" className="paper-card p-6">Aguardando primeira coleta de métricas.</div>}
    {latest && m && <>
      <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className={"h-2.5 w-2.5 rounded-full "+(stale||metrics.isError?"bg-amber-500":"bg-emerald-500")}/>{stale||metrics.isError?"Dados desatualizados":"Coleta recente"}<span>· Última amostra: {new Date(latest.captured_at).toLocaleString("pt-BR")}</span><span>· Coleta a cada minuto</span></div>
      <section aria-label="Recursos do servidor" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Usage icon={Cpu} label="CPU" value={pct(m.cpu_percent)} percent={m.cpu_percent} detail={fmt(m.logical_cpus)+" threads · carga média "+m.load_1.toLocaleString("pt-BR")}/>
        <Temperature value={m.cpu_temp_c} critical={m.cpu_temp_critical_c}/>
        <Usage icon={MemoryStick} label="Memória RAM" value={bytes(m.ram_used)} percent={m.ram_percent} detail={bytes(m.ram_available)+" disponíveis de "+bytes(m.ram_total)}/>
        <Usage icon={HardDrive} label="Armazenamento" value={bytes(m.disk_used)} percent={m.disk_percent} detail={bytes(m.disk_available)+" disponíveis de "+bytes(m.disk_total)}/>
      </section>
      <section className="paper-card space-y-4 p-4 sm:p-5" aria-label="Histórico de recursos"><div><h2 className="font-semibold">Última hora</h2><p className="text-xs text-muted-foreground">CPU, temperatura e RAM por amostra de um minuto.</p></div>{(metrics.data?.history.length??0)>0?<div className="grid gap-4 md:grid-cols-3"><History points={metrics.data!.history} k="cpu_percent" label="CPU"/><History points={metrics.data!.history} k="ram_percent" label="RAM"/><TemperatureHistory points={metrics.data!.history}/></div>:<p className="text-sm text-muted-foreground">Histórico ainda não disponível.</p>}</section>
      <Connection network={m.network}/>
      <ServerAlertsSection/>
      <section aria-label="Usuários" className="space-y-3"><h2 className="font-semibold">Usuários e atividade</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Users} label="Contas totais" value={fmt(m.users_total)} detail="Contas cadastradas, não excluídas"/>
        <Stat icon={Activity} label="Ativos · 15 min" value={fmt(m.active_15m)} detail="Pelo menos um evento registrado"/>
        <Stat icon={Activity} label="Ativos · 24 h" value={fmt(m.active_24h)} detail="Contas distintas com atividade"/>
        <Stat icon={Users} label="Novas · 24 h" value={fmt(m.users_new_24h)} detail="Contas criadas no período"/>
      </div><p className="text-xs text-muted-foreground">Ativos = login, resposta de questão, revisão de flashcard ou mensagem registrada. Não é uma contagem de pessoas online em tempo real; leitura offline ou sem interação não entra.</p></section>
      <section aria-label="Uso do Caderno" className="space-y-3"><h2 className="font-semibold">Uso do Caderno</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={BookOpen} label="Questões públicas" value={fmt(m.questions)} detail="Total do catálogo"/>
        <Stat icon={BookOpen} label="Respostas · 24 h" value={fmt(m.answers_24h)} detail="Tentativas registradas"/>
        <Stat icon={Layers} label="Revisões · 24 h" value={fmt(m.reviews_24h)} detail="Flashcards revisados"/>
        <Stat icon={MessageCircle} label="Mensagens · 24 h" value={fmt(m.messages_24h)} detail="Conversas nos grupos"/>
      </div></section>
      <section aria-label="Banco e disponibilidade" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Database} label="Banco de dados" value={bytes(m.db_bytes)} detail="Tamanho do PostgreSQL"/>
        <Stat icon={Database} label="Conexões do banco" value={fmt(m.db_connections)+" / "+fmt(m.db_max_connections)} detail="Conexões cliente abertas, limite configurado"/>
        <Stat icon={Server} label="Tempo ligado" value={duration(m.uptime_seconds)} detail="Desde a inicialização do servidor"/>
        <Stat icon={MemoryStick} label="Swap em uso" value={bytes(m.swap_used)} detail={"Total: "+bytes(m.swap_total)}/>
      </section>
    </>}
  </main>;
}
