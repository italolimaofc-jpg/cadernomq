import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ByokSchema } from "./byok";
import { promptFlashcardsDocumento, promptFlashcardsErros } from "./flashcards-prompt";

const CardsSchema = z.object({
  cards: z.array(
    z.object({
      front: z.string(),
      back: z.string(),
      tags: z.array(z.string()).default([]),
      difficulty: z.enum(["Fácil", "Média", "Difícil"]).nullable(),
      page: z.number().nullable(),
    }),
  ),
});

export type GeneratedCard = z.infer<typeof CardsSchema>["cards"][number];

async function runCards(db: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>, feature: "generateFlashcards" | "generateFlashcardsFromErrors", byok: import("./byok").Byok | null | undefined, instructions: string, prompt: string): Promise<GeneratedCard[]> {
  const { runLlm, parseAiJson } = await import("./llm.server");
  const outputSchema = CardsSchema.extend({ cards: z.array(CardsSchema.shape.cards.element.extend({ tags: z.array(z.string()) })) });
  const text = await runLlm(db, feature, byok, { system: instructions, messages: [{ role: "user", content: prompt }], jsonSchema: z.toJSONSchema(outputSchema) });
  const result = CardsSchema.safeParse(parseAiJson(text));
  if (!result.success) throw new Error("A IA retornou cartões em formato inválido.");
  return result.data.cards.filter((c) => c.front.trim() && c.back.trim());
}

/** Generates flashcards from a document's text (PDF/DOCX/TXT, extracted client-side). */
export const generateFlashcards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        byok: ByokSchema.nullish(),
        text: z.string().min(50).max(200_000),
        count: z.number().int().min(3).max(50),
        level: z.enum(["basico", "intermediario", "avancado"]),
        area: z.string().max(120),
        subject: z.string().max(120),
      })
      .parse(d),
  )
  .handler(({ data, context }) => {
    const prompt = promptFlashcardsDocumento(data);
    return runCards(context.supabase, "generateFlashcards", data.byok, prompt.system, prompt.user);
  });

/** Generates flashcards targeted at the student's weak subject, from their wrong questions. */
export const generateFlashcardsFromErrors = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        byok: ByokSchema.nullish(),
        area: z.string().max(120),
        subject: z.string().max(160),
        count: z.number().int().min(3).max(30),
        questions: z.array(z.object({ statement: z.string().max(4000), explanation: z.string().max(4000).nullable() })).min(1).max(40),
      })
      .parse(d),
  )
  .handler(({ data, context }) => {
    const prompt = promptFlashcardsErros(data);
    return runCards(context.supabase, "generateFlashcardsFromErrors", data.byok, prompt.system, prompt.user);
  });
