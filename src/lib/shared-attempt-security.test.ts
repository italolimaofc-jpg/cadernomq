// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const event = { userId: "owner", bank: "public" as const, questionId: "question", selected: "VF", at: 123456, ms: 500, gapH: 24 };
afterEach(()=>{ vi.unstubAllEnvs();vi.resetModules();rpc.mockReset(); });
describe("site usa os recibos autoritativos para todas as modalidades",()=>{
  it("habilita V/F e discursivas no backend de produção",async()=>{
    vi.stubEnv("VITE_SUPABASE_URL","https://c--f47d6958-a163-43c9-a1f7-7b03874da753-prod.lovable.cloud");
    const {sharedAttemptEnabled}=await import("./shared-attempt");
    for(const type of ["fechada","certo_errado","verdadeiro_falso","discursiva"]) expect(sharedAttemptEnabled(type)).toBe(true);
  });
  it("também usa RPC em prévias implantadas com URL diferente",async()=>{
    vi.stubEnv("MODE","production");
    vi.stubEnv("VITE_SUPABASE_URL","https://preview.invalid");
    const {sharedAttemptEnabled}=await import("./shared-attempt");
    expect(sharedAttemptEnabled("discursiva")).toBe(true);
  });
  it("envia V/F e discursiva sem enviar gabarito, correção ou histórico fabricado",async()=>{
    rpc.mockImplementation((_fn,args)=>Promise.resolve({data:args.p_event_id,error:null,status:200}));
    const {recordSharedAttempt}=await import("./shared-attempt");
    await recordSharedAttempt({...event,type:"verdadeiro_falso"});
    await recordSharedAttempt({...event,type:"discursiva",selected:"parcial",response:"Minha explicação"});
    expect(rpc.mock.calls[0]![0]).toBe("sync_extended_question_attempt");
    expect(rpc.mock.calls[0]![1]).toMatchObject({p_selected:"VF",p_response:null});
    expect(rpc.mock.calls[1]![1]).toMatchObject({p_selected:"parcial",p_response:"Minha explicação"});
    expect(rpc.mock.calls[1]![1]).not.toHaveProperty("correct");
    expect(rpc.mock.calls[1]![1]).not.toHaveProperty("detail");
  });
  it("tentativas fechadas mantêm assinatura existente e repetem recibo em falha de rede",async()=>{
    rpc.mockResolvedValueOnce({data:null,error:{},status:503}).mockImplementation((_fn,args)=>Promise.resolve({data:args.p_event_id,error:null,status:200}));
    const {recordSharedAttempt}=await import("./shared-attempt");
    await recordSharedAttempt({...event,type:"fechada",selected:"A"});
    expect(rpc.mock.calls[0]![0]).toBe("sync_question_attempt");
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });
});
