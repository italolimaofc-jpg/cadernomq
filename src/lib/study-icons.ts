import { semanticDeckIcon, type SemanticDeckMetadata } from "./semantic-deck-icons";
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
  Hospital,
  Ambulance,
  Bed,
  Ear,
  Accessibility,
  HeartHandshake,
  Biohazard,
  Radiation,
  ScanLine,
  Thermometer,
  Scale,
  Atom,
  Cross,
  FileText,
  NotebookPen,
  Bookmark,
  GraduationCap,
  Lightbulb,
  Target,
  Puzzle,
  Timer,
  CalendarDays,
  ChartLine,
  Image,
  Star,
  BriefcaseMedical,
  HeartCrack,
  FileHeart,
  PillBottle,
  ShieldPlus,
  ShieldAlert,
  Bug,
  BicepsFlexed,
  Footprints,
  Hand,
  AudioLines,
  Apple,
  Droplets,
  ScanHeart,
  BrainCircuit,
  FlaskRound,
  VenusAndMars,
  CircleAlert,
  BookOpenCheck,
  BookMarked,
  LibraryBig,
  FileSearch,
  ClipboardCheck,
  CircleHelp,
  Network,
  GitBranch,
  Presentation,
  Calculator,
  Ruler,
  createLucideIcon,
  Pencil,
  Repeat,
  CalendarCheck,
  AlarmClock,
  Bell,
  Flag,
  Pin,
  Paperclip,
  Archive,
  FolderClosed,
  Tags,
  ListTodo,
  Search,
  Lock,
  Camera,
  Video,
  Mic,
  Music,
  Globe,
  UsersRound,
} from "lucide-react";
import { ANATOMICAL_ICONS, ANATOMICAL_ICON_IDS } from "./anatomical-icons";
import { CAMPAIGN_ICONS, CAMPAIGN_ICON_IDS } from "./campaign-icons";

// Original pregnancy silhouette, using Lucide's stroke and viewbox.
const Gestante = createLucideIcon("Gestante", [
  ["circle", {"cx": "10.5", "cy": "4.4", "r": "2.35", "key": "part0"}],
  ["path", {"d": "M10.4 7c-2.65.5-4.2 2.7-4.2 5.2v2.4L4.8 19h12.8l-1-1.8a4.2 4.2 0 0 0 2.3-3.7c0-2.2-1.8-4-4-4.1-.8-1.3-2.3-2.3-4.5-2.4Z", "key": "part1"}],
  ["path", {"d": "M8 19v3M13 19v3M10 10.5v2.2a2.7 2.7 0 0 0 2.7 2.7H15", "key": "part2"}],
]);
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
  hospital: { label: "Hospital", Icon: Hospital },
  ambulance: { label: "Ambulância", Icon: Ambulance },
  hospital_bed: { label: "Leito / internação", Icon: Bed },
  hearing: { label: "Audição", Icon: Ear },
  rehabilitation: { label: "Reabilitação", Icon: Accessibility },
  palliative: { label: "Cuidados / apoio", Icon: HeartHandshake },
  infectious: { label: "Biossegurança", Icon: Biohazard },
  radiation: { label: "Medicina nuclear", Icon: Radiation },
  imaging: { label: "Radiologia / imagem", Icon: ScanLine },
  temperature: { label: "Temperatura", Icon: Thermometer },
  nutrition: { label: "Peso / nutrição", Icon: Scale },
  chemistry: { label: "Química / bioquímica", Icon: Atom },
  first_aid: { label: "Primeiros socorros", Icon: Cross },
  document: { label: "Documentos", Icon: FileText },
  notebook: { label: "Anotações", Icon: NotebookPen },
  bookmark: { label: "Marcadores", Icon: Bookmark },
  graduation: { label: "Graduação", Icon: GraduationCap },
  idea: { label: "Conceitos", Icon: Lightbulb },
  goal: { label: "Metas", Icon: Target },
  puzzle: { label: "Raciocínio", Icon: Puzzle },
  timer: { label: "Tempo / revisão", Icon: Timer },
  calendar: { label: "Calendário", Icon: CalendarDays },
  chart: { label: "Desempenho", Icon: ChartLine },
  picture: { label: "Ilustrações", Icon: Image },
  favorite: { label: "Favoritos", Icon: Star },
  briefcase_medical: { label: "Atendimento médico", Icon: BriefcaseMedical },
  cardiac_care: { label: "Cardiopatia", Icon: HeartCrack },
  medical_record: { label: "Prontuário", Icon: FileHeart },
  pharmacy: { label: "Farmácia", Icon: PillBottle },
  immune: { label: "Imunologia", Icon: ShieldPlus },
  triage_risk: { label: "Risco clínico", Icon: ShieldAlert },
  microbiology: { label: "Microbiologia", Icon: Bug },
  muscle: { label: "Musculatura", Icon: BicepsFlexed },
  gait: { label: "Marcha", Icon: Footprints },
  hand: { label: "Mão / mobilidade", Icon: Hand },
  audiometry: { label: "Audiometria", Icon: AudioLines },
  food: { label: "Alimentação", Icon: Apple },
  fluids: { label: "Fluidos corporais", Icon: Droplets },
  echo: { label: "Ecocardiografia", Icon: ScanHeart },
  neuroscience: { label: "Neurociência", Icon: BrainCircuit },
  research: { label: "Pesquisa experimental", Icon: FlaskRound },
  sexual_health: { label: "Saúde sexual", Icon: VenusAndMars },
  warning: { label: "Sinais de alerta", Icon: CircleAlert },
  reading_done: { label: "Leitura concluída", Icon: BookOpenCheck },
  references: { label: "Referências", Icon: BookMarked },
  library: { label: "Biblioteca", Icon: LibraryBig },
  article_review: { label: "Revisão de artigos", Icon: FileSearch },
  assessment: { label: "Avaliação", Icon: ClipboardCheck },
  question_help: { label: "Questões / dúvidas", Icon: CircleHelp },
  mind_map: { label: "Mapas conceituais", Icon: Network },
  algorithms: { label: "Algoritmos", Icon: GitBranch },
  slides: { label: "Aulas / apresentações", Icon: Presentation },
  calculations: { label: "Cálculos", Icon: Calculator },
  measures: { label: "Medidas", Icon: Ruler },
  gestante: { label: "Gestante", Icon: Gestante },
  draft: { label: "Rascunhos", Icon: Pencil },
  spaced_review: { label: "Repetição espaçada", Icon: Repeat },
  agenda: { label: "Agenda de estudos", Icon: CalendarCheck },
  alarms: { label: "Alarmes", Icon: AlarmClock },
  reminder: { label: "Lembretes", Icon: Bell },
  priority: { label: "Prioridades", Icon: Flag },
  pin: { label: "Destaques", Icon: Pin },
  attachment: { label: "Anexos", Icon: Paperclip },
  archive: { label: "Arquivo", Icon: Archive },
  collection: { label: "Coleções", Icon: FolderClosed },
  tags: { label: "Etiquetas", Icon: Tags },
  tasks: { label: "Tarefas", Icon: ListTodo },
  search: { label: "Busca de materiais", Icon: Search },
  private: { label: "Privacidade", Icon: Lock },
  camera: { label: "Fotografias", Icon: Camera },
  video: { label: "Vídeos", Icon: Video },
  mic: { label: "Áudios", Icon: Mic },
  music: { label: "Sons", Icon: Music },
  globe: { label: "Saúde global", Icon: Globe },
  teams: { label: "Equipes / colaboração", Icon: UsersRound },
  ...ANATOMICAL_ICONS,
  ...CAMPAIGN_ICONS,
} as const;

export type StudyIconId = keyof typeof STUDY_ICONS;
/** Agrupamentos visuais do seletor; não alteram a taxonomia clínica. */
export const STUDY_ICON_GROUPS = [
  { name: "Órgãos e estruturas anatômicas", ids: ANATOMICAL_ICON_IDS },
  { name: "Laços de conscientização", ids: CAMPAIGN_ICON_IDS },
  { name: "Saúde e assistência", ids: ["clinical", "heart", "baby", "gestante", "women", "brain", "blood", "surgery", "skin", "vaccine", "medicines", "prevention", "emergency", "hospital", "ambulance", "hospital_bed", "rehabilitation", "palliative", "temperature", "nutrition", "first_aid", "briefcase_medical", "cardiac_care", "medical_record", "pharmacy", "triage_risk", "food", "sexual_health", "warning"] },
  { name: "Anatomia e diagnóstico", ids: ["bone", "breathing", "eye", "body", "lab", "microscope", "genetics", "tests", "hearing", "infectious", "radiation", "imaging", "chemistry", "immune", "microbiology", "muscle", "gait", "hand", "audiometry", "fluids", "echo", "neuroscience", "research"] },
  { name: "Estudo e revisão", ids: ["book", "protocol", "kit", "deck", "document", "notebook", "graduation", "idea", "goal", "puzzle", "timer", "chart", "reading_done", "references", "library", "article_review", "assessment", "question_help", "mind_map", "algorithms", "slides", "calculations", "measures", "draft", "spaced_review"] },
  { name: "Organização", ids: ["folder", "bookmark", "calendar", "favorite", "agenda", "alarms", "reminder", "priority", "pin", "attachment", "archive", "collection", "tags", "tasks", "search", "private"] },
  { name: "Mídia e colaboração", ids: ["picture", "camera", "video", "mic", "music", "globe", "teams"] },
] as const satisfies readonly { name: string; ids: readonly StudyIconId[] }[];

export type StudyCatalogIconTarget = { area: string; subject?: string };
export type StudyFolderIconTarget = { folderPath: readonly string[] } & SemanticDeckMetadata;
export type StudyIconTarget = StudyCatalogIconTarget | { kitId: string; title: string } | ({ deckId: string } & SemanticDeckMetadata) | { notebookId: string; title: string } | StudyFolderIconTarget;
type IconPrefs = Record<string, StudyIconId>;

export const studyIconStorageKey = (account: string) => `caderno:study-icons:v1:${account}`;
export const studyIconTargetKey = (target: StudyIconTarget) =>
  "kitId" in target ? `kit:${target.kitId}` : "deckId" in target ? `deck:${target.deckId}` : "notebookId" in target ? `notebook:${target.notebookId}` : "folderPath" in target ? `deck-folder:${JSON.stringify(target.folderPath)}` : JSON.stringify([target.area, target.subject ?? null]);

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function defaultStudyIcon(target: StudyIconTarget): StudyIconId {
  if ("kitId" in target) return "kit";
  if ("deckId" in target) return semanticDeckIcon(target,"deck");
  if ("notebookId" in target) return "book";
  if ("folderPath" in target) return semanticDeckIcon({...target,path:target.folderPath},"folder");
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
