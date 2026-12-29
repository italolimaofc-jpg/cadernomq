import { z } from "zod";
import type { QuestionTopic } from "./study-question-filters";

export const TAXONOMY_V2_PATH = "/api/catalogo/v2";
const text = z.string().min(1);
const id = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
const pairKey = (area: string, subject: string) => JSON.stringify([area, subject]);

// Projection is deliberately explicit. Unknown fields are discarded, including private
// material references, question bodies, or credentials accidentally added upstream.
export const taxonomyV2Schema = z.object({
  version: z.literal(2),
  manifestHash: z.string().regex(/^[0-9a-f]{64}$/i),
  revision: z.number().int().nonnegative(),
  facetHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  areas: z.array(z.object({ id, nome: text, slug: text, grupo_navegacao: text })),
  assuntos: z.array(z.object({ id, area_id: id, nome: text, slug: text })),
  aliases: z.array(z.object({ area_anterior: text, assunto_anterior: text, assunto_id: id })),
  legados: z.array(
    z.object({ id, area: text, assunto: text, slug_area: text, slug_assunto: text }),
  ),
  destinos: z.array(z.object({ legado_id: id, assunto_id: id })),
  facetas: z.array(
    z.object({
      area: text,
      assunto: text,
      quantidade: z.number().int().nonnegative(),
      canonico: z.boolean(),
    }),
  ),
});
export type TaxonomyV2 = z.infer<typeof taxonomyV2Schema>;

export function parseTaxonomyV2(value: unknown): TaxonomyV2 {
  const catalog = taxonomyV2Schema.parse(value);
  const unique = (keys: string[]) => new Set(keys).size === keys.length;
  const areas = new Map(catalog.areas.map((a) => [a.id, a.nome]));
  const subjects = new Map(catalog.assuntos.map((s) => [s.id, s]));
  const legacies = new Set(catalog.legados.map((l) => l.id));
  if (
    !catalog.areas.length ||
    !catalog.assuntos.length ||
    !unique(catalog.areas.map((a) => a.id)) ||
    !unique(catalog.areas.map((a) => a.nome)) ||
    !unique(catalog.assuntos.map((s) => s.id)) ||
    !unique(catalog.assuntos.map((s) => pairKey(s.area_id, s.nome))) ||
    !unique(catalog.legados.map((l) => l.id)) ||
    !unique(catalog.legados.map((l) => pairKey(l.area, l.assunto))) ||
    !unique(
      catalog.aliases.map((a) =>
        pairKey(pairKey(a.area_anterior, a.assunto_anterior), a.assunto_id),
      ),
    ) ||
    !unique(catalog.destinos.map((d) => pairKey(d.legado_id, d.assunto_id))) ||
    !unique(catalog.facetas.map((f) => pairKey(f.area, f.assunto))) ||
    catalog.assuntos.some((s) => !areas.has(s.area_id)) ||
    catalog.aliases.some((a) => !subjects.has(a.assunto_id)) ||
    catalog.destinos.some((d) => !legacies.has(d.legado_id) || !subjects.has(d.assunto_id))
  )
    throw new Error("Catálogo canônico inválido");
  return catalog;
}

export type TopicDestination = QuestionTopic & { id: string };
export type TaxonomyReview = {
  reviewId: string;
  kind: "canonical" | "alias" | "legacy" | "unknown";
  reason: string;
  suggestions: TopicDestination[];
  original: QuestionTopic;
};

export function taxonomyIndex(catalog: TaxonomyV2) {
  const areas = new Map(catalog.areas.map((a) => [a.id, a.nome]));
  const destinations = new Map<string, TopicDestination>();
  const canonical = new Map<string, TopicDestination>();
  for (const s of catalog.assuntos) {
    const dest = { id: s.id, area: areas.get(s.area_id)!, subject: s.nome };
    destinations.set(s.id, dest);
    canonical.set(pairKey(dest.area, dest.subject), dest);
  }
  const aliases = new Map<string, Map<string, TopicDestination>>();
  const equivalents = new Map<string, QuestionTopic[]>();
  for (const a of catalog.aliases) {
    const key = pairKey(a.area_anterior, a.assunto_anterior);
    const dest = destinations.get(a.assunto_id)!;
    const map = aliases.get(key) ?? new Map();
    map.set(dest.id, dest);
    aliases.set(key, map);
  }
  // A raw canonical label always remains itself. Never combine competing IDs.
  for (const a of catalog.aliases) {
    const key = pairKey(a.area_anterior, a.assunto_anterior);
    const target = aliases.get(key);
    if (target?.size !== 1 || (canonical.has(key) && canonical.get(key)!.id !== a.assunto_id))
      continue;
    const group = equivalents.get(a.assunto_id) ?? [];
    group.push({ area: a.area_anterior, subject: a.assunto_anterior });
    equivalents.set(a.assunto_id, group);
  }
  const historic = new Map<string, TopicDestination[]>();
  const legacyById = new Map(catalog.legados.map((l) => [l.id, l]));
  const legacy = new Map(catalog.legados.map((l) => [pairKey(l.area, l.assunto), l]));
  for (const d of catalog.destinos) {
    const l = legacyById.get(d.legado_id)!;
    const key = pairKey(l.area, l.assunto);
    const list = historic.get(key) ?? [];
    list.push(destinations.get(d.assunto_id)!);
    historic.set(key, list);
  }
  const active = new Map(
    catalog.facetas
      .filter((f) => f.quantidade > 0)
      .map((f) => [pairKey(f.area, f.assunto), f.quantidade]),
  );
  function approvedDestination(topic: QuestionTopic) {
    const key = pairKey(topic.area, topic.subject);
    const exact = canonical.get(key);
    const options = aliases.get(key);
    if (exact) return exact;
    return options?.size === 1 ? [...options.values()][0] : undefined;
  }
  function related(topic: QuestionTopic): QuestionTopic[] {
    const dest = approvedDestination(topic);
    if (!dest || dest.area !== topic.area) return [topic];
    // Existing query API filters area and subjects separately. Cross-area union
    // would create an unwanted Cartesian product; do not widen it.
    return [
      ...new Map(
        [topic, dest, ...(equivalents.get(dest.id) ?? [])]
          .filter((p) => p.area === topic.area)
          .map((p) => [pairKey(p.area, p.subject), { area: p.area, subject: p.subject }]),
      ).values(),
    ];
  }
  function review(topic: QuestionTopic): TaxonomyReview {
    const key = pairKey(topic.area, topic.subject);
    const exact = canonical.get(key);
    const chosen = aliases.get(key);
    const old = legacy.get(key);
    const suggestions = exact
      ? []
      : chosen?.size
        ? [...chosen.values()]
        : (historic.get(key) ?? []);
    return {
      reviewId: exact?.id ?? old?.id ?? "nao-catalogado:" + encodeURIComponent(key),
      kind: exact
        ? "canonical"
        : chosen?.size === 1
          ? "alias"
          : old || chosen
            ? "legacy"
            : "unknown",
      reason: exact
        ? "Par canônico; o conteúdo clínico continua sujeito à revisão editorial."
        : chosen?.size === 1
          ? "Alias aprovado para consulta; confirme a classificação do conteúdo antes de alterar o rótulo."
          : old || chosen
            ? "Rótulo legado preservado; destinos históricos são sugestões de revisão, não equivalências."
            : "Par ainda não identificado no catálogo; revisão editorial necessária.",
      suggestions,
      original: { area: topic.area, subject: topic.subject },
    };
  }
  function navigation(areaSlug: string, subjectSlug: string, slugOf: (name: string) => string) {
    const matches = catalog.legados.filter(
      (l) =>
        (slugOf(l.area) === areaSlug || l.slug_area === areaSlug) &&
        (slugOf(l.assunto) === subjectSlug || l.slug_assunto === subjectSlug),
    );
    // If two historical raw labels accidentally have the same normalized URL,
    // show all candidate destinations; do not resolve to a single label.
    const result = new Map<string, TopicDestination>();
    for (const l of matches) {
      const topic = { area: l.area, subject: l.assunto };
      for (const dest of review(topic).suggestions)
        if (active.has(pairKey(dest.area, dest.subject))) result.set(dest.id, dest);
    }
    return [...result.values()];
  }
  return { related, review, navigation, active, approvedDestination, canonical, historic };
}

/** Do not fall back to guessed identities. Old clients still use /api/catalogo. */
export async function fetchTaxonomyV2(signal?: AbortSignal): Promise<TaxonomyV2 | null> {
  const response = await fetch(TAXONOMY_V2_PATH, {
    signal: signal ?? AbortSignal.timeout(8_000),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) return null;
  return parseTaxonomyV2(await response.json());
}
