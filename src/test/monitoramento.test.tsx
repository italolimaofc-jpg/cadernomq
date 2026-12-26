import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { Monitoramento, readMonitorPayload } from "@/routes/monitoramento";
const f=vi.hoisted(()=>({role:false, pending:false, error:null as null|{code:string}, enabled:false, data:undefined as unknown}));
vi.mock("@/lib/account",()=>({accountQueryKey:()=>["account",1],useAdminRole:()=>({data:f.role,isPending:f.pending,isError:false})}));
vi.mock("@/lib/store",()=>({useSession:()=>({session:{user:{id:"test-user"}},accountVersion:1})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=>()=>({})}));
vi.mock("@tanstack/react-query",()=>({useQuery:(options:{enabled:boolean;queryKey?:unknown[]})=>{if(options.queryKey?.includes("server-alerts"))return {data:[],isPending:false,isError:false,error:null,isFetching:false,refetch:vi.fn()};f.enabled=options.enabled;return {data:f.data,isPending:false,isError:!!f.error,error:f.error,isFetching:false,refetch:vi.fn()}}}));
const sample={latest:{captured_at:new Date().toISOString(),metrics:{cpu_percent:18.5,logical_cpus:4,ram_total:8e9,ram_used:2e9,ram_available:6e9,ram_percent:25,swap_total:4e9,swap_used:1e6,disk_total:120e9,disk_available:100e9,disk_used:20e9,disk_percent:16.7,uptime_seconds:3600,load_1:0.5,users_total:15,users_new_24h:1,active_15m:2,active_24h:5,questions:27184,answers_24h:40,reviews_24h:50,messages_24h:3,db_bytes:326e6,db_connections:7,db_max_connections:100}},history:[]};
beforeEach(()=>{f.role=false;f.pending=false;f.error=null;f.data=sample;});
afterEach(cleanup);
describe("monitoramento administrativo",()=>{
 it("não habilita consulta nem renderiza métricas se não admin",()=>{render(<Monitoramento/>);expect(f.enabled).toBe(false);expect(screen.getByRole("alert")).toHaveTextContent("apenas para administradores");expect(screen.queryByText("Contas totais")).not.toBeInTheDocument()});
 it("mostra métricas reais e a explicação de ativos ao administrador",()=>{f.role=true;render(<Monitoramento/>);expect(f.enabled).toBe(true);expect(screen.getByRole("heading",{name:"Monitoramento"})).toBeInTheDocument();expect(screen.getByText("Contas totais")).toBeInTheDocument();expect(screen.getByText("15")).toBeInTheDocument();expect(screen.getByText(/Não é uma contagem/)).toBeInTheDocument()});
 it("não exibe cache anterior quando autorização é revogada",()=>{f.role=true;f.error={code:"42501"};render(<Monitoramento/>);expect(screen.getByRole("alert")).toHaveTextContent("Acesso restrito");expect(screen.queryByText("Contas totais")).not.toBeInTheDocument()});
 it("valida forma, tempo e métricas numéricas",()=>{expect(readMonitorPayload(sample).latest?.metrics.users_total).toBe(15);expect(readMonitorPayload({latest:null,history:[]})).toEqual({latest:null,history:[]});expect(()=>readMonitorPayload({latest:{captured_at:"bad",metrics:sample.latest.metrics},history:[]})).toThrow();expect(()=>readMonitorPayload({latest:{captured_at:new Date().toISOString(),metrics:{cpu_percent:"10"}},history:[]})).toThrow()});

 it("exibe temperatura real, limite do sensor e histórico sem tratar temperatura como percentual",()=>{
   f.role=true;f.data={latest:{...sample.latest,metrics:{...sample.latest.metrics,cpu_temp_c:57.5,cpu_temp_critical_c:105}},history:[{captured_at:new Date().toISOString(),cpu_percent:18.5,ram_percent:25,cpu_temp_c:57.5}]};
   render(<Monitoramento/>);
   expect(screen.getByText("57,5 °C")).toBeInTheDocument();
   expect(screen.getByText(/Limite crítico do sensor: 105 °C/)).toBeInTheDocument();
   expect(screen.getByRole("img",{name:/Temperatura da CPU: histórico/})).toBeInTheDocument();
 });
 it("mantém o painel funcional quando não há sensor ou o histórico é antigo",()=>{
   f.role=true;f.data={latest:{...sample.latest,metrics:{...sample.latest.metrics,cpu_temp_c:null,cpu_temp_critical_c:null}},history:[{captured_at:new Date().toISOString(),cpu_percent:20,ram_percent:25}]};
   render(<Monitoramento/>);
   expect(screen.getByText("Indisponível")).toBeInTheDocument();
   expect(screen.getByText("Aguardando leituras de temperatura.")).toBeInTheDocument();
   expect(screen.getByText("Contas totais")).toBeInTheDocument();
 });
 it("ignora leitura inválida sem descartar as demais métricas",()=>{
   const value=readMonitorPayload({latest:{...sample.latest,metrics:{...sample.latest.metrics,cpu_temp_c:999,cpu_temp_critical_c:"erro"}},history:[]});
   expect(value.latest?.metrics.cpu_temp_c).toBeNull();expect(value.latest?.metrics.cpu_temp_critical_c).toBeNull();expect(value.latest?.metrics.users_total).toBe(15);
 });
 it("apresenta Ethernet, Wi-Fi reserva, velocidade negociada e tráfego apenas a admins",()=>{
   const network={primary:"ethernet",ethernet_connected:true,wifi_connected:true,link_mbps:1000,rx_mbps:8.125,tx_mbps:0};
   f.data=readMonitorPayload({latest:{...sample.latest,metrics:{...sample.latest.metrics,network}},history:[]});
   render(<Monitoramento/>);expect(screen.queryByRole("region",{name:"Conexão do servidor"})).not.toBeInTheDocument();cleanup();
   f.role=true;render(<Monitoramento/>);expect(screen.getByRole("region",{name:"Conexão do servidor"})).toBeInTheDocument();
   expect(screen.getByText("1 Gbps")).toBeInTheDocument();expect(screen.getByText("8,125 Mbps")).toBeInTheDocument();expect(screen.getByText("0 Mbps")).toBeInTheDocument();
   expect(screen.getByText("Ethernet: conectado · Wi-Fi: conectado")).toBeInTheDocument();
 });
 it("exibe fallback Wi-Fi e tolera amostras antigas, ausentes ou inválidas",()=>{
   f.role=true;f.data=readMonitorPayload({latest:{...sample.latest,metrics:{...sample.latest.metrics,network:{primary:"wifi",ethernet_connected:false,wifi_connected:true,link_mbps:-1,rx_mbps:null,tx_mbps:"erro"}}},history:[]});
   render(<Monitoramento/>);expect(screen.getByText(/conexão cabeada está sem sinal/)).toBeInTheDocument();expect(screen.getAllByText("Sem leitura")).toHaveLength(3);cleanup();
   f.data=readMonitorPayload(sample);render(<Monitoramento/>);expect(screen.getByText("Aguardando dados de conexão.")).toBeInTheDocument();expect(screen.getByText("Contas totais")).toBeInTheDocument();
 });
});
