// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
vi.mock("../integrations/supabase/client.server",()=>({supabaseAdmin:{}}));
import {responderLegacyBackup,LEGACY_BACKUP_PATH} from "./legacy-media-backup.server";
const url="https://example.com"+LEGACY_BACKUP_PATH, token="b".repeat(64), id=(n:number)=>"fca00000-0000-4000-8000-"+String(n).padStart(12,"0");
const path=id(1)+"/"+id(2)+".png",job=id(3);
const item={status:"claimed",job,item:id(4),lease:id(5),path,destination:job+"/"+path,mime:"image/png",bytes:12,sha256:null};
const blob=new Blob([Uint8Array.from([1,2,3,4,5,6,7,8,9,10,11,12])]);
const req=()=>new Request(url,{method:"POST",headers:{"X-Caderno-Backup-Token":token}});
const fixture=()=>{
 const backups=new Map<string,Blob>();
 return {backups,io:{claim:vi.fn().mockResolvedValue(item),digest:vi.fn().mockResolvedValue(true),source:vi.fn().mockResolvedValue(blob),backup:vi.fn(async(p:string)=>backups.get(p)??null),upload:vi.fn(async(p:string,b:Blob)=>{backups.set(p,b)}),finish:vi.fn(async(_h,_i,code:string)=>({status:code==="ok"?"done":"paused",completed:code==="ok"?1:0,remaining:code==="ok"?0:1}))}};
};
describe("executor backup",()=>{
 it("rejeita token ausente, query e destino não vinculado ao job",async()=>{
  const {io}=fixture();
  expect((await responderLegacyBackup(new Request(url),io)).status).toBe(404);
  expect((await responderLegacyBackup(new Request(url+"?path=other",{method:"POST",headers:{"X-Caderno-Backup-Token":token}}),io)).status).toBe(404);
  expect(io.claim).not.toHaveBeenCalled();
  io.claim.mockResolvedValue({...item,destination:id(9)+"/"+path});
  expect((await responderLegacyBackup(req(),io)).status).toBe(503);
  expect(io.upload).not.toHaveBeenCalled();
 });
 it("persiste hash antes de copiar, relê backup e original, não exporta links",async()=>{
  const {io,backups}=fixture();const r=await responderLegacyBackup(req(),io);
  expect(await r.json()).toEqual({status:"done",completed:1,remaining:0});
  expect(io.claim.mock.calls[0]?.[0]).not.toBe(token);
  expect(io.digest.mock.invocationCallOrder[0]).toBeLessThan(io.upload.mock.invocationCallOrder[0]!);
  expect(io.source).toHaveBeenCalledTimes(2);
  expect(backups.has(item.destination)).toBe(true);
  expect(io.finish.mock.calls[0]?.[2]).toBe("ok");
 });
 it("não sobrescreve cópia divergente; pausa",async()=>{
  const {io,backups}=fixture();backups.set(item.destination,new Blob([new Uint8Array(12)]));
  expect(await (await responderLegacyBackup(req(),io)).json()).toEqual({status:"paused",completed:0,remaining:1});
  expect(io.upload).not.toHaveBeenCalled();
  expect(io.finish.mock.calls[0]?.[2]).toBe("copy_failed");
 });
});
