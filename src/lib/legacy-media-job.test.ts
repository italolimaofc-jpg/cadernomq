// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
vi.mock("../integrations/supabase/client.server",()=>({supabaseAdmin:{}}));
import {responderLegacyJob,LEGACY_JOB_PATH} from "./legacy-media-job.server";
const url="https://example.com"+LEGACY_JOB_PATH;
const token="a".repeat(64);
const parent="fea00000-0000-4000-8000-000000000001";
const item={status:"claimed",item:"fea00000-0000-4000-8000-000000000002",lease:"fea00000-0000-4000-8000-000000000003",origin:"https://example.com",path:parent+"/fea00000-0000-4000-8000-000000000004.png",destination:parent+"/fea00000-0000-4000-8000-000000000005.png",mime:"image/png",refs:[{table:"summaries",id:parent,count:1}],sha256:null};
const png=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,1])],{type:"image/png"});
const req=()=>new Request(url,{method:"POST",headers:{"X-Caderno-Migration-Token":token}});
const fixture=()=>{
 const map=new Map([[item.path,png]]);
 const io={claim:vi.fn().mockResolvedValue(item),digest:vi.fn().mockResolvedValue(true),reserve:vi.fn().mockResolvedValue(true),download:vi.fn(async(p:string)=>map.get(p)??null),upload:vi.fn(async(p:string,b:Blob)=>{map.set(p,b)}),commit:vi.fn().mockResolvedValue({status:"committed",rows:1}),finish:vi.fn().mockImplementation(async(_a,_b,c:string)=>c==="ok"?{status:"progress",completed:1,remaining:1}:{status:"paused",completed:0,remaining:2})};
 return {io,map};
};
describe("executor de mídia legado",()=>{
 it("não consulta banco sem token ou com método/query improprios",async()=>{
  const {io}=fixture();
  expect((await responderLegacyJob(new Request(url),io)).status).toBe(404);
  expect((await responderLegacyJob(new Request(url,{method:"POST"}),io)).status).toBe(404);
  expect((await responderLegacyJob(new Request(url+"?path=other",{method:"POST",headers:{"X-Caderno-Migration-Token":token}}),io)).status).toBe(404);
  expect(io.claim).not.toHaveBeenCalled();
 });
 it("copia bytes, persiste hash, reserva antes do upload e retorna só contagem",async()=>{
  const {io,map}=fixture();const res=await responderLegacyJob(req(),io);
  expect(res.status).toBe(200);expect(await res.json()).toEqual({status:"progress",completed:1,remaining:1});
  expect(io.claim.mock.calls[0]?.[0]).not.toBe(token);
  expect(io.digest.mock.invocationCallOrder[0]).toBeLessThan(io.reserve.mock.invocationCallOrder[0]!);
  expect(io.reserve.mock.invocationCallOrder[0]).toBeLessThan(io.upload.mock.invocationCallOrder[0]!);
  expect(io.commit).toHaveBeenCalledOnce();expect(map.has(item.path)).toBe(true);
  expect(io.finish.mock.calls[0]?.[2]).toBe("ok");
 });
 it("cópia inválida ou caminho de outra conta nunca chega ao commit",async()=>{
  const {io,map}=fixture();map.set(item.destination,new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,2])]));
  const r=await responderLegacyJob(req(),io);expect(await r.json()).toEqual({status:"paused",completed:0,remaining:2});
  expect(io.commit).not.toHaveBeenCalled();expect(io.upload).not.toHaveBeenCalled();
  io.claim.mockResolvedValue({...item,destination:"aaaaaaaa-0000-4000-8000-000000000001/fea00000-0000-4000-8000-000000000005.png"});
  expect((await responderLegacyJob(req(),io)).status).toBe(503);
 });
 it("aceita retry com cópia íntegra sem sobrescrever",async()=>{
  const {io,map}=fixture();map.set(item.destination,png);io.commit.mockResolvedValue({status:"already_committed",rows:1});
  expect((await responderLegacyJob(req(),io)).status).toBe(200);expect(io.upload).not.toHaveBeenCalled();
 });
});
