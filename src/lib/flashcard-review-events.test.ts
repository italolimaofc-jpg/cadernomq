// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { sendReviewEvent, type ReviewEvent } from "./flashcard-review-events";
const event: ReviewEvent = { id: "event", cardId: "card", rating: "sei", reviewedAt: "2026-12-20T12:00:00Z" };
describe("revisões online com recibo",()=>{
  it("repete falha de transporte com exatamente o mesmo evento",async()=>{
    const send=vi.fn().mockResolvedValueOnce({status:503,error:{},data:null}).mockResolvedValueOnce({status:200,error:null,data:"duplicate"});
    expect(await sendReviewEvent(event,send,()=>true,async()=>{})).toBe("duplicate");
    expect(send.mock.calls).toEqual([[event],[event]]);
  });
  it("não insiste após falha de permissão",async()=>{
    const send=vi.fn().mockResolvedValue({status:403,error:{code:"42501"},data:null});
    await expect(sendReviewEvent(event,send,()=>true,async()=>{})).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("não envia para outra conta após troca durante retry",async()=>{
    const send=vi.fn().mockRejectedValue(new Error("offline"));
    let active=true;
    expect(await sendReviewEvent(event,send,()=>active,async()=>{active=false})).toBe("cancelled");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("cartão excluído não é tratado como sucesso de revisão",async()=>{
    expect(await sendReviewEvent(event,vi.fn().mockResolvedValue({status:200,error:null,data:"missing"}),()=>true)).toBe("missing");
  });
});
