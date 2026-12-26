import { cleanup,render,screen,waitFor } from "@testing-library/react";
import { beforeEach,afterEach,expect,it,vi } from "vitest";
import { AdminServerAlertNotifier, ServerAlertPanel } from "@/components/AdminServerAlerts";
import { readServerAlerts,type ServerAlert } from "@/lib/server-alerts";
const f=vi.hoisted(()=>({admin:true,err:false,account:"admin-1",data:[] as unknown[],enabled:false,toast:vi.fn(),dismiss:vi.fn(),navigate:vi.fn()}));
vi.mock("@/lib/account",()=>({accountQueryKey:()=>["account",1],useAdminRole:()=>({data:f.admin,isError:false})}));
vi.mock("@/lib/store",()=>({useSession:()=>({session:{user:{id:f.account}},accountVersion:1})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@tanstack/react-query",()=>({useQuery:(o:{enabled:boolean})=>{f.enabled=o.enabled;return {data:f.data,isError:f.err,isPending:false}}}));
vi.mock("@tanstack/react-router",()=>({useNavigate:()=>f.navigate}));
vi.mock("sonner",()=>({toast:{warning:f.toast,dismiss:f.dismiss}}));
const event:ServerAlert={id:"1",metric:"cpu",threshold:90,opened_value:91.5,peak_value:95,last_value:92,opened_at:new Date().toISOString(),last_seen_at:new Date().toISOString(),resolved_at:null};
beforeEach(()=>{f.admin=true;f.err=false;f.account="admin-1";f.data=[event];f.toast.mockClear();f.dismiss.mockClear();sessionStorage.clear()});
afterEach(cleanup);
it("exibe condição, valor e pico no painel, com resolução",()=>{
 render(<ServerAlertPanel alerts={[event,{...event,id:"2",metric:"temperature",threshold:85,opened_value:86,peak_value:90,last_value:77,resolved_at:new Date().toISOString()}]}/>);
 expect(screen.getByText("Uso da CPU · 91,5%")).toBeInTheDocument();
 expect(screen.getByText("Temperatura da CPU · 86 °C")).toBeInTheDocument();
 expect(screen.getByText("Normalizado")).toBeInTheDocument();
});
it("notifica uma única vez e não mantém alerta depois de perda de autorização",async()=>{
 const view=render(<AdminServerAlertNotifier/>);
 await waitFor(()=>expect(f.toast).toHaveBeenCalledTimes(1));
 view.rerender(<AdminServerAlertNotifier/>);
 expect(f.toast).toHaveBeenCalledTimes(1);
 f.admin=false;view.rerender(<AdminServerAlertNotifier/>);
 expect(f.enabled).toBe(false);expect(f.dismiss).toHaveBeenCalled();expect(f.toast).toHaveBeenCalledTimes(1);
});
it("não consulta ou mostra alertas para conta comum",()=>{
 f.admin=false;render(<AdminServerAlertNotifier/>);expect(f.enabled).toBe(false);expect(f.toast).not.toHaveBeenCalled();
});
it("valida os dados retornados pela RPC",()=>{
 expect(readServerAlerts([event])).toEqual([event]);
 expect(()=>readServerAlerts([{...event,metric:"other"}])).toThrow();
 expect(()=>readServerAlerts([{...event,opened_at:"bad"}])).toThrow();
});
