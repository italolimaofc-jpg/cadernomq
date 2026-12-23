import {
  Activity,
  Baby,
  Bandage,
  Bone,
  BookOpen,
  BookCopy,
  Brain,
  ClipboardList,
  Dna,
  Droplet,
  Eye,
  FlaskConical,
  FolderOpen,
  HeartPulse,
  Layers,
  Microscope,
  PersonStanding,
  Pill,
  Scissors,
  ShieldCheck,
  Stethoscope,
  Syringe,
  TestTubeDiagonal,
  Venus,
  Wind,
} from "lucide-react";

export const STUDY_ICONS = {
  book: { label: "Livro / estudo", Icon: BookOpen },
  clinical: { label: "Clínica", Icon: Stethoscope },
  heart: { label: "Coração", Icon: HeartPulse },
  baby: { label: "Infância / gestação", Icon: Baby },
  women: { label: "Saúde da mulher", Icon: Venus },
  brain: { label: "Neurologia", Icon: Brain },
  blood: { label: "Sangue", Icon: Droplet },
  surgery: { label: "Cirurgia", Icon: Scissors },
  bone: { label: "Ossos", Icon: Bone },
  skin: { label: "Pele / curativos", Icon: Bandage },
  breathing: { label: "Respiração", Icon: Wind },
  eye: { label: "Olhos / visão", Icon: Eye },
  body: { label: "Anatomia", Icon: PersonStanding },
  lab: { label: "Laboratório", Icon: FlaskConical },
  microscope: { label: "Microscopia", Icon: Microscope },
  genetics: { label: "Genética", Icon: Dna },
  tests: { label: "Exames", Icon: TestTubeDiagonal },
  vaccine: { label: "Vacinas / injeções", Icon: Syringe },
  medicines: { label: "Medicamentos", Icon: Pill },
  prevention: { label: "Prevenção", Icon: ShieldCheck },
  emergency: { label: "Emergências", Icon: Activity },
  protocol: { label: "Checklist / protocolo", Icon: ClipboardList },
  folder: { label: "Materiais diversos", Icon: FolderOpen },
  kit: { label: "Kit de estudo", Icon: Layers },
  deck: { label: "Baralho de flashcards", Icon: BookCopy },
} as const;

export type StudyIconId = keyof typeof STUDY_ICONS;
export type StudyCatalogIconTarget = { area: string; subject?: string };
export type StudyIconTarget = StudyCatalogIconTarget | { kitId: string; title: string } | { deckId: string; title: string };
type IconPrefs = Record<string, StudyIconId>;

export const studyIconStorageKey = (account: string) => `caderno:study-icons:v1:${account}`;
export const studyIconTargetKey = (target: StudyIconTarget) =>
  "kitId" in target ? `kit:${target.kitId}` : "deckId" in target ? `deck:${target.deckId}` : JSON.stringify([target.area, target.subject ?? null]);

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function defaultStudyIcon(target: StudyIconTarget): StudyIconId {
  if ("kitId" in target) return "kit";
  if ("deckId" in target) return "deck";
  const { area, subject } = target;
  if (subject && !["Sem assunto", "Sem vínculo"].includes(subject)) {
    const name = normalize(subject);
    if (/imuniza|vacin/.test(name)) return "vaccine";
    if (/farmac|medicament|anticoagul|antibiot/.test(name)) return "medicines";
    if (/anemia|hemorrag|transfus|hemostas/.test(name)) return "blood";
    if (/arr(itmi|itm)|cardi|pressao arterial|hipertensao/.test(name)) return "heart";
    if (/asma|respirat|pneumoni|bronqui|tuberculo/.test(name)) return "breathing";
    if (/epilep|convuls|mening|neurol/.test(name)) return "brain";
    if (/parto|gesta|neonat|recem.nascid|puerper/.test(name)) return "baby";
    if (/endometr|mama|ovari|ovul|vulv|sangramento uterin/.test(name)) return "women";
    if (/cirurg|operatori|apendic|hernia|abdome agudo/.test(name)) return "surgery";
    if (/fratur|osteo|ortop/.test(name)) return "bone";
    if (/dermat|cutane|eczema|psorias/.test(name)) return "skin";
    if (/geneti|car(i|i[oó])tip|cromossom/.test(name)) return "genetics";
    if (/triagem|diagnosti|rastre|eletrocardio/.test(name)) return "tests";
    if (/prevenc|seguranca|profilax/.test(name)) return "prevention";
  }
  const name = normalize(area);
  if (/emergenc|urgenc|intensiv/.test(name)) return "emergency";
  if (/pediatr|neonat|obstetr/.test(name)) return "baby";
  if (/ginecol|mastol/.test(name)) return "women";
  if (/cardiol|vascular/.test(name)) return "heart";
  if (/neur|psiquiatr/.test(name)) return "brain";
  if (/hemat/.test(name)) return "blood";
  if (/cirurg/.test(name)) return "surgery";
  if (/ortop|reumatol/.test(name)) return "bone";
  if (/dermat/.test(name)) return "skin";
  if (/pneum/.test(name)) return "breathing";
  if (/oftalm/.test(name)) return "eye";
  if (/anatom/.test(name)) return "body";
  if (/farmacol/.test(name)) return "medicines";
  if (/genet/.test(name)) return "genetics";
  if (/infect|patolog|microbiol/.test(name)) return "microscope";
  if (/endocr|nefrol|hepatol/.test(name)) return "lab";
  if (/prevent|saude coletiva|epidemiol/.test(name)) return "prevention";
  if (/clinica|gastro|medicina/.test(name)) return "clinical";
  return name === "sem vinculo" ? "folder" : "book";
}

export function decodeStudyIcons(raw: string | null): IconPrefs {
  try {
    const data: unknown = JSON.parse(raw ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(
      Object.entries(data).filter(
        (entry): entry is [string, StudyIconId] =>
          typeof entry[1] === "string" && Object.hasOwn(STUDY_ICONS, entry[1]),
      ),
    );
  } catch {
    return {};
  }
}
