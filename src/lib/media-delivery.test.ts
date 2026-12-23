// @vitest-environment node
import { describe,it,expect,vi } from "vitest";
vi.mock("../integrations/supabase/client.server",()=>({supabaseAdmin:{}}));
import { responderMidia, MEDIA_SIGNED_SECONDS, publicStorageLink } from "./media-delivery.server";
const id="fea00000-0000-4000-8000-000000000001";
const path="fea00000-0000-4000-8000-000000000002/fea00000-0000-4000-8000-000000000003.png";
const url="https://cadernomq.lovable.app/api/media/"+id;
describe("entrega revogável de mídia",()=>{
 it("encaminha somente para URL assinada de 120 segundos, sem cache da autorização",async()=>{
  const lookup=vi.fn().mockResolvedValue(path);
  const sign=vi.fn().mockResolvedValue("https://storage.invalid/signed?token=fake");
  const r=await responderMidia(new Request(url),lookup,sign);
  expect(r.status).toBe(302);expect(r.headers.get("Cache-Control")).toContain("no-store");
  expect(r.headers.get("Location")).toContain("signed");expect(lookup).toHaveBeenCalledWith(id);
  expect(sign).toHaveBeenCalledWith(path,MEDIA_SIGNED_SECONDS);expect(MEDIA_SIGNED_SECONDS).toBe(120);
 });
 it("não assina referência revogada, inválida ou path inesperado",async()=>{
  const sign=vi.fn();const lookup=vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce("../private");
  expect((await responderMidia(new Request(url),lookup,sign)).status).toBe(404);
  expect((await responderMidia(new Request(url),lookup,sign)).status).toBe(404);
  expect((await responderMidia(new Request(url+"?path=other"),lookup,sign)).status).toBe(404);
  expect((await responderMidia(new Request(url.replace(id,"unknown")),lookup,sign)).status).toBe(404);
  expect(sign).not.toHaveBeenCalled();expect(lookup).toHaveBeenCalledTimes(2);
 });
 it("usa a origem pública do Storage e rejeita destino que não seja o objeto assinado solicitado",()=>{
  const suffix="/storage/v1/object/sign/question-images/"+path+"?token=short";
  expect(publicStorageLink("http://internal.invalid"+suffix,path,"https://public.invalid")).toBe("https://public.invalid"+suffix);
  expect(publicStorageLink("https://evil.invalid/redirect?token=x",path,"https://public.invalid")).toBeNull();
 });
 it("rejeita métodos de escrita e não revela erro interno",async()=>{
  const lookup=vi.fn().mockRejectedValue(new Error("storage private"));
  const sign=vi.fn();
  expect((await responderMidia(new Request(url,{method:"POST"}),lookup,sign)).status).toBe(405);
  const r=await responderMidia(new Request(url),lookup,sign);
  expect(r.status).toBe(503);expect(await r.text()).toBe("");
  expect(sign).not.toHaveBeenCalled();
 });
});
