import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect,useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle,CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { alertValue,metricName,useServerAlerts,type ServerAlert } from "@/lib/server-alerts";

export function AdminServerAlertNotifier(){
  const {alerts,authorized,account}=useServerAlerts();
  const navigate=useNavigate();
  const seen=useRef(new Set<string>());
  const activeToasts=useRef(new Set<string>());
  useEffect(()=>{
    seen.current=new Set();
    if(account)try{
      const saved=JSON.parse(sessionStorage.getItem("caderno-server-alerts:"+account)??"[]");
      if(Array.isArray(saved))seen.current=new Set(saved.filter(x=>typeof x==="string"&&/^\d+$/.test(x)).slice(-100));
    }catch{ /* storage unavailable */ }
    const visible=activeToasts.current;
    return ()=>{for(const id of visible)toast.dismiss(id);visible.clear();};
  },[account]);
  useEffect(()=>{
    if(!authorized||!account){for(const id of activeToasts.current)toast.dismiss(id);activeToasts.current.clear();return;}
    const fresh=alerts.filter(a=>!seen.current.has(a.id)&&(a.resolved_at===null||Date.now()-Date.parse(a.opened_at)<5*60_000));
    for(const alert of fresh){
      seen.current.add(alert.id);
      const id="server-alert-"+account+"-"+alert.id;
      activeToasts.current.add(id);
      toast.warning(metricName[alert.metric]+" atingiu "+alertValue(alert.metric,alert.opened_value),{
        id,description:alert.resolved_at?"O incidente foi normalizado.":"Limite: "+alertValue(alert.metric,alert.threshold)+".",
        action:{label:"Monitoramento",onClick:()=>void navigate({to:"/monitoramento"})},
        duration:12_000
      });
    }
    if(fresh.length)try{sessionStorage.setItem("caderno-server-alerts:"+account,JSON.stringify([...seen.current].slice(-100)));}catch{ /* storage unavailable */ }
  },[alerts,authorized,account,navigate]);
  return null;
}

export function ServerAlertPanel({alerts,loading,error}: {alerts:ServerAlert[];loading?:boolean;error?:boolean}){
  const active=alerts.filter(a=>a.resolved_at===null);
  return <section aria-label="Alertas do servidor" className="paper-card p-4 sm:p-5 space-y-3">
    <header className="flex items-center justify-between gap-2"><div><h2 className="font-semibold flex items-center gap-2"><AlertTriangle className="size-4 text-amber-500" aria-hidden="true"/> Alertas do servidor</h2><p className="text-xs text-muted-foreground">CPU e RAM ≥ 90% · temperatura ≥ 85 °C</p></div><span className={"chip "+(active.length?"text-amber-500":"text-muted-foreground")}>{active.length} ativo(s)</span></header>
    {loading&&!alerts.length?<LoadingBlock kind="list" label="Carregando alertas..." />:error?<p role="alert" className="text-sm text-muted-foreground">Não foi possível carregar os alertas.</p>:!alerts.length?<p className="text-sm text-muted-foreground flex items-center gap-2"><CheckCircle2 className="size-4 text-emerald-500"/> Nenhum alerta registrado.</p>:<div className="space-y-2">
      {alerts.slice(0,15).map(a=><article className="rounded-lg border p-3 flex flex-wrap justify-between gap-2" key={a.id}>
        <div><p className="font-medium text-sm">{metricName[a.metric]} · {alertValue(a.metric,a.opened_value)}</p><p className="text-xs text-muted-foreground">{new Date(a.opened_at).toLocaleString("pt-BR")} · Pico: {alertValue(a.metric,a.peak_value)}</p></div>
        <span className={"chip "+(a.resolved_at?"text-muted-foreground":"text-amber-500")}>{a.resolved_at?"Normalizado":"Ativo"}</span>
      </article>)}
    </div>}
    <p className="text-xs text-muted-foreground">Um aviso por ocorrência; o alerta rearma após CPU/RAM abaixo de 85% ou temperatura abaixo de 80 °C. Notificações também são enviadas aos dispositivos registrados dos administradores.</p>
  </section>;
}
export function ServerAlertsSection(){
  const state=useServerAlerts();
  return <ServerAlertPanel alerts={state.alerts} loading={state.loading} error={state.error}/>;
}
