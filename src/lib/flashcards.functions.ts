import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ByokSchema } from "./byok";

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

const LEVELS = {
  basico: "BÁSICO: definições, conceitos, classificações e características.",
  intermediario: "INTERMEDIÁRIO: mecanismos fisiológicos, relações entre estruturas, processos fisiopatológicos e relações de causa e consequência.",
  avancado: "AVANÇADO: raciocínio clínico, correlações anatomoclínicas, interpretação de mecanismos e integração de diferentes disciplinas.",
} as const;

const RULES =
  "Regras: priorize o conteúdo do texto enviado; não invente informações; evite perguntas genéricas; crie cartões objetivos e didáticos; evite redundâncias; divida assuntos complexos em cartões menores; priorize conceitos relevantes para avaliações acadêmicas; produza respostas completas o suficiente para permitir compreensão; informe em 'page' a página de origem quando houver marcadores [[PÁGINA n]].";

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
  .handler(({ data, context }) =>
    runCards(context.supabase, "generateFlashcards", data.byok,
      `Você cria flashcards de estudo a partir de um documento. Gere exatamente ${data.count} cartões (frente = pergunta/termo/conceito, verso = resposta/explicação) sobre a disciplina "${data.area}" e o assunto "${data.subject}". Nível de profundidade: ${LEVELS[data.level]}. ${RULES}`,
      data.text,
    ),
  );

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
    const material = data.questions
      .map((q, i) => `Questão ${i + 1} (errada pelo estudante): ${q.statement}${q.explanation ? `\nComentário: ${q.explanation}` : ""}`)
      .join("\n\n");
    return runCards(context.supabase, "generateFlashcardsFromErrors", data.byok,
      `Você cria flashcards de estudo direcionados às dificuldades de um estudante de "${data.area}", assunto "${data.subject}". Analise as questões que ele errou e os comentários disponíveis, identifique os conceitos necessários para compreender os erros e gere exatamente ${data.count} cartões (frente = pergunta/conceito, verso = explicação) que corrijam essas lacunas de conhecimento. Não crie cartões que apenas repitam as alternativas das questões. ${RULES}`,
      material,
    );
  });
