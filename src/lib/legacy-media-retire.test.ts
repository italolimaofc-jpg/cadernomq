// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
vi.mock("../integrations/supabase/client.server",()=>({supabaseAdmin:{}}));
import {responderLegacyRetire,LEGACY_RETIRE_PATH} from "./legacy-media-retire.server";
const url="https://example.com"+LEGACY_RETIRE_PATH, token="b".repeat(64), id=(n:number)=>"fda00000-0000-4000-8000-"+String(n).padStart(12,"0");
const path=id(1)+"/"+id(2)+".png",target=id(1)+"/"+id(3)+".png";
const bytes=new Uint8Array(12),blob=new Blob([bytes]), sha=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b=>b.toString(16).padStart(2,"0")).join("");
const item={status:"claimed",item:id(4),lease:id(5),path,target_bucket:"question-images",target,mime:"image/png",bytes:12,sha256:sha,pilot:true,previously_checked:false,probe_url:null,stage:"remove"};
const req=()=>new Request(url,{method:"POST",headers:{"X-Caderno-Retire-Token":token}});
const fixture=()=>{
 let source:Blob|null=blob;
 return {io:{claim:vi.fn().mockResolvedValue(item),checked:vi.fn().mockResolvedValue(true),prepareProbe:vi.fn().mockResolvedValue(true),waitProbe:vi.fn(async(_h:string,_i:unknown,_retry:boolean)=>({status:"waiting",completed:0,remaining:1})).mockResolvedValue({status:"waiting",completed:0,remaining:1}),download:vi.fn(async(_b:string,p:string)=>p===path?source:blob),signed:vi.fn().mockResolvedValue("https://example.com/signed"),readSigned:vi.fn(async(_url:string,_bytes:number,_fresh?:boolean)=>source?{ok:true,absent:false,sha}:{ok:false,absent:true,sha:null}),remove:vi.fn(async(p:string)=>{if(p!==path)throw Error("target");source=null;return true;}),finish:vi.fn(async(_h,_i,code:string)=>({status:code==="ok"?"pilot_done":"paused",completed:code==="ok"?1:0,remaining:code==="ok"?0:1}))}};
};
describe("executor de revogação",()=>{
 it("rejeita requisições sem token, query e troca de destino",async()=>{
  const {io}=fixture();
  expect((await responderLegacyRetire(new Request(url),io)).status).toBe(404);
  expect((await responderLegacyRetire(new Request(url+"?path=other",{method:"POST",headers:{"X-Caderno-Retire-Token":token}}),io)).status).toBe(404);
  expect(io.claim).not.toHaveBeenCalled();
  io.claim.mockResolvedValue({...item,target:path});expect((await responderLegacyRetire(req(),io)).status).toBe(503);
  expect(io.remove).not.toHaveBeenCalled();
 });
 it("registra probe antes de remover, espera o cache e revalida a mesma URL",async()=>{
  const {io}=fixture();
  expect(await (await responderLegacyRetire(req(),io)).json()).toEqual({status:"waiting",completed:0,remaining:1});
  expect(io.checked.mock.invocationCallOrder[0]).toBeLessThan(io.prepareProbe.mock.invocationCallOrder[0]!);
  expect(io.prepareProbe.mock.invocationCallOrder[0]).toBeLessThan(io.remove.mock.invocationCallOrder[0]!);
  expect(io.remove).toHaveBeenCalledExactlyOnceWith(path);
  expect(io.finish).not.toHaveBeenCalled();
  io.claim.mockResolvedValue({...item,stage:"probe",probe_url:"https://example.com/signed"});
  expect(await (await responderLegacyRetire(req(),io)).json()).toEqual({status:"pilot_done",completed:1,remaining:0});
  expect(io.readSigned).toHaveBeenCalledTimes(3);
  expect(io.readSigned.mock.calls[2]?.[2]).toBe(true);
  expect(io.finish.mock.calls[0]?.[2]).toBe("ok");
  expect(io.remove).toHaveBeenCalledTimes(1);
 });
 it("não remove se checksum do destino divergir ou DB negar",async()=>{
  const {io}=fixture();io.download.mockResolvedValueOnce(new Blob([new Uint8Array([1])]));
  expect(await (await responderLegacyRetire(req(),io)).json()).toEqual({status:"paused",completed:0,remaining:1});expect(io.remove).not.toHaveBeenCalled();
  io.checked.mockResolvedValue(false);
  expect(await (await responderLegacyRetire(req(),io)).json()).toEqual({status:"paused",completed:0,remaining:1});expect(io.remove).not.toHaveBeenCalled();
 });
 it("adia nova verificação se cache ainda servir a URL, sem remover nada",async()=>{
  const {io}=fixture();io.claim.mockResolvedValue({...item,stage:"probe",probe_url:"https://example.com/signed"});
  io.readSigned.mockResolvedValue({ok:true,absent:false,sha});
  expect(await (await responderLegacyRetire(req(),io)).json()).toEqual({status:"waiting",completed:0,remaining:1});
  expect(io.waitProbe.mock.calls[0]?.[2]).toBe(true);
  expect(io.remove).not.toHaveBeenCalled();
 });
});
