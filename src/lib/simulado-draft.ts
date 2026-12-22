import { z } from "zod";
import type { Attempt, Question } from "./store";

const attemptSchema = z.object({
  selected: z.string().min(1),
  correct: z.boolean(),
  at: z.number().finite(),
  response: z.string().optional(),
});

const questionSchema = z.object({
  id: z.string().min(1),
  source: z.string(),
  area: z.string(),
  subject: z.string(),
  statement: z.string(),
  options: z.array(z.object({ letter: z.string(), text: z.string() })),
  answer: z.string().nullable(),
  explanation: z.string().nullable(),
  images: z.array(z.string()),
  banca: z.string().nullish(),
  ano: z.number().int().nullish(),
  imagePresentation: z
    .object({
      layout: z.enum(["stacked", "side-by-side"]),
      captions: z.array(z.string()),
    })
    .optional(),
});

const settingsSchema = z.object({
  areas: z.array(z.string()),
  subjects: z.array(z.string()),
  institutions: z.array(z.string()),
  years: z.array(z.string()),
  tags: z.array(z.string()),
  unanswered: z.boolean(),
});

const pendingSchema = z.record(
  z.string(),
  z.object({ response: z.string().min(1), ms: z.number().finite().nonnegative() }),
);
const draftSchema = z.object({
  version: z.literal(1),
  id: z.uuid(),
  updatedAt: z.number().finite(),
  source: z.enum(["privado", "publico"]),
  exam: z.array(questionSchema).nonempty(),
  attempts: z.record(z.string(), attemptSchema),
  pendingDiscursive: pendingSchema.optional(),
  settings: settingsSchema,
});

export type SimuladoDraft = {
  version: 1;
  id: string;
  source: "privado" | "publico";
  updatedAt: number;
  exam: Question[];
  attempts: Record<string, Attempt>;
  pendingDiscursive?: Record<string, { response: string; ms: number }> | undefined;
  settings: z.infer<typeof settingsSchema>;
};

export const SIMULADO_TTL_MS = 24 * 60 * 60 * 1000;

export function isSimuladoExpired(draft: Pick<SimuladoDraft, "updatedAt">, now = Date.now()) {
  return now - draft.updatedAt >= SIMULADO_TTL_MS;
}

const prefix = (owner: string) => `caderno:simulado:v1:${encodeURIComponent(owner)}:`;
const scopedKey = (owner: string, id: string) => prefix(owner) + id;

export function readSimuladoDrafts(
  storage: Storage,
  owner: string,
  now = Date.now(),
): SimuladoDraft[] {
  const list: SimuladoDraft[] = [];
  const expired: string[] = [];
  const start = prefix(owner);
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(start)) continue;
    try {
      const data = draftSchema.safeParse(JSON.parse(storage.getItem(key) ?? "null"));
      if (!data.success || scopedKey(owner, data.data.id) !== key) continue;
      const draft = data.data;
      if (isSimuladoExpired(draft, now)) {
        expired.push(key);
        continue;
      }
      const ids = new Set(draft.exam.map((q) => q.id));
      const attempts = Object.fromEntries(
        Object.entries(draft.attempts)
          .filter(([id]) => ids.has(id))
          .map(([id, { response, ...attempt }]) => [
            id,
            { ...attempt, ...(response === undefined ? {} : { response }) },
          ]),
      );
      if (ids.size === draft.exam.length && Object.keys(attempts).length < draft.exam.length) {
        const exam = draft.exam.map(({ banca, ano, imagePresentation, ...q }) => ({
          ...q,
          ...(banca === undefined ? {} : { banca }),
          ...(ano === undefined ? {} : { ano }),
          ...(imagePresentation === undefined ? {} : { imagePresentation }),
        }));
        const pendingDiscursive =
          draft.pendingDiscursive &&
          Object.fromEntries(
            Object.entries(draft.pendingDiscursive).filter(
              ([id]) => !attempts[id] && exam.some((q) => q.id === id && q.options.length === 0),
            ),
          );
        list.push({
          ...draft,
          exam,
          attempts,
          ...(pendingDiscursive ? { pendingDiscursive } : {}),
        });
      }
    } catch {
      // A damaged record should not hide other saved simulados.
    }
  }
  // Remove only this account’s expired records after walking storage keys.
  for (const key of expired) {
    try {
      storage.removeItem(key);
    } catch {
      /* do not show an expired record if removal is blocked */
    }
  }
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function simuladoAnsweredCount(draft: SimuladoDraft) {
  return draft.exam.filter((q) => !!draft.attempts[q.id] || !!draft.pendingDiscursive?.[q.id])
    .length;
}

export function saveSimuladoDraft(storage: Storage, owner: string, draft: SimuladoDraft) {
  const key = scopedKey(owner, draft.id);
  if (draft.exam.every((q) => Object.hasOwn(draft.attempts, q.id))) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify(draft));
}

export function removeSimuladoDraft(storage: Storage, owner: string, id: string) {
  storage.removeItem(scopedKey(owner, id));
}
