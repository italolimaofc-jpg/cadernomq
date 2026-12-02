import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ByokSchema } from "./byok";

const QuestionSchema = z.object({
  questions: z.array(
    z.object({
      area: z.string(),
      subject: z.string(),
      statement: z.string(),
      options: z.array(z.object({ letter: z.string(), text: z.string() })),
      answer: z.string().nullable(),
      explanation: z.string().nullable(),
      page: z.number().nullable(),
      hasImage: z.boolean(),
    }),
  ),
});

export type ExtractedQuestion = z.infer<typeof QuestionSchema>["questions"][number];
/** A question ready to be saved (from PDF, JSON or the form). */
export type NewQuestion = Omit<ExtractedQuestion, "page" | "hasImage"> & { images?: string[]; tags?: string[] };

export const extractQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    text: z.string().max(200_000), byok: ByokSchema.nullish(),
    pdfBase64: z.string().max(18_000_000).optional(),
    pageOffset: z.number().int().min(0).max(100_000).default(0),
  }).refine((d) => d.text.trim().length >= 20 || (d.byok?.provider === "gemini" && !!d.pdfBase64), "Este PDF é imagem. Use o Gemini ou o prompt externo.").parse(d))
  .handler(async ({ data, context }) => {
    const { runLlm, parseAiJson } = await import("./llm.server");
    const text = await runLlm(context.supabase, "extractQuestions", data.byok, {
      system: "Você extrai questões de provas a partir de texto de PDF. Para cada questão: identifique separadamente a ÁREA (grande área/disciplina, ex.: 'Matemática', 'Direito Constitucional'; em medicina a especialidade, ex.: 'Cardiologia', 'Pediatria', 'Ginecologia e Obstetrícia', 'Cirurgia', 'Medicina Preventiva') e o ASSUNTO (tema específico dentro da área, ex.: área 'Cardiologia' e assunto 'Hipertensão arterial'; área 'Matemática' e assunto 'Geometria plana'); use nomes curtos e consistentes entre questões, o enunciado completo, as alternativas (letra e texto; para Certo/Errado use letras 'C' e 'E'; questões Verdadeiro ou Falso também devem ser tratadas como Certo ou Errado com C='Certo' e E='Errado'), a resposta correta (letra) se houver gabarito no texto, senão resolva você mesmo e informe a letra, e uma explicação breve. O texto tem marcadores [[PÁGINA n]]: informe em 'page' a página onde a questão começa, e em 'hasImage' true se o enunciado se referir a figura, imagem, gráfico, tabela, ECG, radiografia ou esquema. Se houver tabela no enunciado (exames, quadros), reproduza-a como tabela Markdown (| col | col |, linha | --- |) em linhas próprias. Não invente questões." + ` Se houver PDF anexado, suas páginas começam na página global ${data.pageOffset + 1}; informe page usando essa numeração global.`,
      messages: [{ role: "user", content: data.text || "Extraia as questões do PDF anexado." }],
      jsonSchema: z.toJSONSchema(QuestionSchema),
      ...(data.byok?.provider === "gemini" && data.pdfBase64 ? { pdfBase64: data.pdfBase64 } : {}),
    });
    const result = QuestionSchema.safeParse(parseAiJson(text));
    if (!result.success) throw new Error("A IA retornou questões em formato inválido. Tente um PDF menor.");
    return result.data.questions.filter((q) => q.statement.trim() && q.options.length >= 2);
  });
