import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const Msg = z.strictObject({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(60_000).regex(/\S/),
});
type Message = z.infer<typeof Msg>;

export const historySchema = z
  .array(Msg)
  .min(1)
  .max(40)
  .refine(
    (messages) =>
      messages.length % 2 === 1 &&
      messages.every(({ role }, i) => role === (i % 2 === 0 ? "user" : "assistant")),
    "A conversa deve alternar os papéis e começar e terminar com uma pergunta.",
  );

// Bind the complete transcript to the account, including the original question.
export function authorizeHistory(userId: string, messages: Message[], signature?: string) {
  const secret = process.env["DEEPEN_HISTORY_SECRET"];
  if (!secret?.trim())
    throw new Error(
      "Aprofundar indisponível. A assinatura do histórico não está configurada no servidor.",
    );
  const key = createHmac("sha256", secret).update("caderno/deepen/history/v1").digest();
  const sign = (history: Message[]) =>
    createHmac("sha256", key)
      .update(JSON.stringify([userId, history.map(({ role, content }) => [role, content])]))
      .digest();

  // Only the final user message may be new. Verify before reserving the AI quota.
  if (messages.length > 1 || signature !== undefined) {
    if (
      messages.length === 1 ||
      !signature ||
      !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature, "hex"), sign(messages.slice(0, -1)))
    ) {
      throw new Error("Histórico inválido. Reinicie a conversa.");
    }
  }
  return (content: string) => sign([...messages, { role: "assistant", content }]).toString("hex");
}
