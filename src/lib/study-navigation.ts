export type StudyTab = "resumo" | "flashcards" | "questoes";
export type StudyBank = "public" | "private";
export type KitViewSearch = {
  studyKit?: string | undefined;
  kitView?: StudyTab | undefined;
  kitTopic?: string | undefined;
};

function parseKitView(search: Record<string, unknown>): KitViewSearch {
  const { studyKit, kitView, kitTopic } = search;
  if (
    typeof studyKit !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(studyKit)
  )
    return {};
  return {
    studyKit,
    kitView:
      kitView === "resumo" || kitView === "flashcards" || kitView === "questoes"
        ? kitView
        : undefined,
    kitTopic: typeof kitTopic === "string" && kitTopic.length <= 4096 ? kitTopic : undefined,
  };
}

export type StudySearch = KitViewSearch & {
  area?: string | undefined;
  subject?: string | undefined;
  novoResumo?: true | undefined;
  tab?: StudyTab | undefined;
  bank?: StudyBank | undefined;
};

export function parseStudySearch(search: Record<string, unknown>): StudySearch {
  const { area, subject, tab, bank } = search;
  return {
    ...parseKitView(search),
    ...(search["novoResumo"] === true ? { novoResumo: true as const } : {}),
    area: typeof area === "string" && area ? area : undefined,
    subject: typeof subject === "string" && subject ? subject : undefined,
    tab: tab === "resumo" || tab === "flashcards" || tab === "questoes" ? tab : undefined,
    bank: bank === "public" || bank === "private" ? bank : undefined,
  };
}

// These records have names, not taxonomy IDs. Include the exact code points so
// similar names, punctuation, and accents never send a user to another topic.
export function studySlug(name: string): string {
  const prefix =
    name
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "tema";
  return `${prefix}~${Array.from(name, (ch) => ch.codePointAt(0)!.toString(36)).join(".")}`;
}

type Classified = { area: string; subject: string };

export function countDeckCards(cards: readonly { deck_id: string }[]) {
  const counts = new Map<string, number>();
  for (const { deck_id } of cards) counts.set(deck_id, (counts.get(deck_id) ?? 0) + 1);
  return counts;
}
type Counts = {
  summaries: number;
  flashcards: number;
  publicCount?: number;
  privateCount?: number;
};
type Subject = Counts & { name: string };
export type StudyArea = Counts & { name: string; subjects: Subject[] };

const compareName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name, "pt-BR");

type TopicCount = { kind: string; parent: string | null; value: string; n: number };
export function groupStudyMaterials(
  summaries: readonly Classified[],
  decks: readonly (Classified & { cardCount: number })[],
  questions?: {
    publicTopics?: readonly TopicCount[] | undefined;
    privateTopics?: readonly TopicCount[] | undefined;
  },
): StudyArea[] {
  const areas = new Map<string, Counts & { subjects: Map<string, Subject> }>();
  function add(items: readonly (Classified & { cardCount?: number })[], kind: keyof Counts) {
    for (const { area, subject, cardCount } of items) {
      const count = cardCount ?? 1;
      if (!area.trim() || count <= 0) continue;
      let group = areas.get(area);
      if (!group) {
        group = { summaries: 0, flashcards: 0, subjects: new Map() };
        areas.set(area, group);
      }
      group[kind] = (group[kind] ?? 0) + count;
      if (!subject.trim()) continue;
      let topic = group.subjects.get(subject);
      if (!topic) {
        topic = { name: subject, summaries: 0, flashcards: 0 };
        group.subjects.set(subject, topic);
      }
      topic[kind] = (topic[kind] ?? 0) + count;
    }
  }

  add(summaries, "summaries");
  add(decks, "flashcards");
  function include(rows: readonly TopicCount[] | undefined, key: "publicCount" | "privateCount") {
    if (!rows) return;
    for (const facet of rows) {
      if (
        facet.kind !== "subject" ||
        !facet.parent ||
        !facet.value ||
        !Number.isFinite(Number(facet.n))
      )
        continue;
      add([{ area: facet.parent, subject: facet.value, cardCount: Number(facet.n) }], key);
    }
  }
  include(questions?.publicTopics, "publicCount");
  include(questions?.privateTopics, "privateCount");
  return Array.from(areas, ([name, { subjects, ...counts }]) => ({
    name,
    ...counts,
    subjects: [...subjects.values()].sort(compareName),
  })).sort(compareName);
}

export type StudyReturnSearch = KitViewSearch & { studyArea?: string; studySubject?: string };

export function parseStudyReturn(search: Record<string, unknown>): StudyReturnSearch {
  const kit = parseKitView(search);
  if (kit.studyKit) return kit;
  const { studyArea, studySubject } = search;
  const isSlug = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length <= 2048 &&
    /^[a-z0-9-]+~[a-z0-9]+(?:\.[a-z0-9]+)*$/.test(value);
  return isSlug(studyArea) && isSlug(studySubject) ? { studyArea, studySubject } : {};
}
