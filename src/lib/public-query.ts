import { MODALIDADE_LABELS } from "./exam-taxonomy";
import { z } from 'zod';
import { parsePublicTags } from './public-tags';
export const PAGE_SIZE = 25;
export const publicSearchSchema = z.object({
  page: z.coerce.number().int().min(0).catch(0),
  area: z.array(z.string()).catch([]), subject: z.array(z.string()).catch([]),
  banca: z.array(z.string()).catch([]), ano: z.array(z.string()).catch([]), tipo: z.array(z.string()).catch([]),
  modalidade: z.array(z.string()).catch([]).transform(values=>[...new Set(values.filter(v=>Object.hasOwn(MODALIDADE_LABELS,v) || (v.startsWith("r_mais:") && v.length>7 && v.length<=300)))].slice(0,100)),
  tags: z.array(z.string()).catch([]).transform(parsePublicTags),
  origem: z.string().trim().max(600).optional().catch(undefined),
  status: z.enum(['Todas', 'Não respondidas', 'Respondidas', 'Acertadas', 'Erradas', 'review']).catch('Todas'),
  sort: z.enum(['padrao', 'ano-desc', 'ano-asc', 'resp', 'instituicao', 'area', 'assunto', 'random']).catch('padrao'),
  search: z.string().catch(''), q: z.string().catch(''), seed: z.string().catch(''), goal: z.number().int().min(1).max(5).catch(1),
});
export type PublicFilters = z.infer<typeof publicSearchSchema>;
export function parsePublicSearch(input: unknown): PublicFilters {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return publicSearchSchema.parse({ ...raw, subject: raw['subject'] ?? (typeof raw['assunto'] === 'string' ? [raw['assunto']] : []) });
}
export const cleanSearch = (s: string) => s.replace(/[%_]/g, ' ').trim();
export type TopicStats = { area: string; subject: string; total: number; right: number; wrong: number; ms: number };
export type BankStats = { total: number; done: number; right: number; topics: TopicStats[]; areas: { name: string; total: number; right: number; wrong: number; ms: number }[]; days: { date: string; total: number; right: number }[]; activity: { date: string; total: number; right: number }[] };
