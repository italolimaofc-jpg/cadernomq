// @vitest-environment node
import { beforeEach,describe,it,expect,vi } from "vitest";
const m=vi.hoisted(()=>({getUser:vi.fn(),upload:vi.fn(),remove:vi.fn(),rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{auth:{getUser:m.getUser},storage:{from:()=>({upload:m.upload,remove:m.remove})},rpc:m.rpc}}));
import { uploadImage } from "./images";
const link="https://cadernomq.lovable.app/api/media/fea00000-0000-4000-8000-000000000001";
beforeEach(()=>{vi.clearAllMocks();m.getUser.mockResolvedValue({data:{user:{id:"owner"}}});m.upload.mockResolvedValue({error:null});m.remove.mockResolvedValue({error:null});});
describe("upload sem Storage token permanente",()=>{
 it("persiste apenas o endereço revogável registrado",async()=>{
  m.rpc.mockResolvedValue({data:link,error:null});
  expect(await uploadImage(new Blob(["png"],{type:"image/png"}))).toBe(link);
  expect(m.rpc).toHaveBeenCalledWith("caderno_media_register",{p_path:expect.stringMatching(/^owner\/.+\.png$/)});
  expect(m.remove).not.toHaveBeenCalled();
 });
 it("transfere apenas raster e falha fechado em erro sem retornar URL de dez anos",async()=>{
  await expect(uploadImage(new Blob(["svg"],{type:"image/svg+xml"}))).rejects.toThrow();
  expect(m.upload).not.toHaveBeenCalled();
  m.rpc.mockResolvedValue({data:null,error:{code:"PGRST202"}});
  await expect(uploadImage(new Blob(["png"],{type:"image/png"}))).rejects.toThrow("registrar");
  expect(m.remove).toHaveBeenCalledTimes(1);
 });
});
