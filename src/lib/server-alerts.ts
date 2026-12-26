import { useQuery } from "@tanstack/react-query";
import { accountQueryKey,useAdminRole } from "@/lib/account";
import { useSession } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";

export type ServerAlert={id:string;metric:"cpu"|"ram"|"temperature";threshold:number;opened_value:number;peak_value:number;last_value:number;opened_at:string;last_seen_at:string;resolved_at:string|null};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
export const metricName={cpu:"Uso da CPU",ram:"Memória RAM",temperature:"Temperatura da CPU"} as const;
export const alertValue=(metric:ServerAlert["metric"],n:number)=>n.toLocaleString("pt-BR",{maximumFractionDigits:1})+(metric==="temperature"?" °C":"%");
export function readServerAlerts(data:unknown):ServerAlert[]{
  if(!Array.isArray(data)||data.length>100)throw new Error("Resposta de alertas inválida");
  for(const a of data){
    if(!a||typeof a!=="object"||typeof a.id!=="string"||!/^\d+$/.test(a.id)||!["cpu","ram","temperature"].includes(a.metric)||
      ![a.threshold,a.opened_value,a.peak_value,a.last_value].every(finite)||!date(a.opened_at)||!date(a.last_seen_at)||(a.resolved_at!==null&&!date(a.resolved_at)))throw new Error("Alerta inválido");
  }
  return data as ServerAlert[];
}
export function useServerAlerts(){
  const {session,accountVersion}=useSession();
  const {data:isAdmin,isError}=useAdminRole();
  const enabled=!!session?.user.id&&isAdmin===true&&!isError;
  const query=useQuery({
    queryKey:[...accountQueryKey(accountVersion),session?.user.id,"server-alerts"],enabled,
    refetchInterval:60_000,refetchIntervalInBackground:false,staleTime:30_000,retry:false,gcTime:0,
    queryFn:async({signal})=>{const {data,error}=await supabase.rpc("admin_server_alerts").abortSignal(signal);if(error)throw Object.assign(new Error(error.message),{code:error.code});return readServerAlerts(data);}
  });
  return {alerts:enabled&&!query.isError?query.data??[]:[],authorized:enabled&&!query.isError,loading:enabled&&query.isPending,error:enabled&&query.isError,account:session?.user.id};
}
