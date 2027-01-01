import type { StudyIconId } from "./study-icons";

/** Metadata-only defaults for flashcard decks and folders, never persisted as overrides.
 * Keep this rule set byte-identical on web and Android. */
export type SemanticDeckMetadata = {
  title: string;
  area?: string | undefined;
  subject?: string | undefined;
  path?: readonly string[] | undefined;
};
const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
const generic = /^(?:|geral|sem vinculo|sem assunto|baralho|baralhos|pasta|pastas|curso|medicina|caderno organizado v1|revisao|flashcards|diversos|miscelanea|outros|introducao|questoes|teoria|resumo|resumos)$/;
type Rule = readonly [RegExp, StudyIconId];
/** More specific organ/physiological concepts before broad specialties. */
const topics: readonly Rule[] = [
  [/\b(mama[rs]?|mamari\w*|mastit\w*|mamograf\w*|birads|bi rads|fibroadenoma\w*)\b/, "breast_anatomical"],
  [/\b(placent\w*|descolamento prematuro)\b/, "placenta"],
  [/\b(gesta\w*|pre eclamps\w*|eclamps\w*|pre natal|cardiotocogr\w*|gravidez|parto\w*|puerper\w*|obstetr\w*)\b/, "gestante"],
  [/\b(neonat\w*|recem nascid\w*|amamenta\w*|aleitamento\w*|prematur\w*)\b/, "baby"],
  [/\b(uter\w*|endometr\w*|mioma\w*|adenomios\w*|colo uterino|sangramento uterino)\b/, "uterus"],
  [/\b(ovari\w*|ovul\w*|adnex\w*|vulv\w*|contracep\w*|climater\w*|menopaus\w*|menstr\w*|infertil\w*)\b/, "women"],
  [/\b(tireoid\w*|hipotire\w*|hipertire\w*|doenca de graves)\b/, "thyroid"],
  [/\b(hipofis\w*|hipopituitar\w*|acromegali\w*|prolactin\w*)\b/, "pituitary"],
  [/\b(suprarren\w*|adren\w*|cushing|addison|hiperaldosteron\w*)\b/, "adrenals"],
  [/\b(pancrea\w*|diabet\w*|insulin\w*|hipoglic\w*|cetoacidose)\b/, "pancreas"],
  [/\b(aort\w*)\b/, "aorta"],
  [/\b(arterit\w*|arteriopati\w*|doenca arterial periferica|isquemia arterial)\b/, "artery"],
  [/\b(trombose venosa|tromboembolismo venoso|varize\w*|insuficiencia venosa)\b/, "vein"],
  [/\b(renal\w*|renais|nefropat\w*|nefrit\w*|nefrot\w*|glomerul\w*|litias\w* renal|dialise|hemodialise|rim|rins|uremic\w*)\b/, "kidneys"],
  [/\b(bexiga|vesical|cistit\w*|incontinenc\w* urin\w*|infecc\w* urin\w*)\b/, "bladder"],
  [/\b(asma|dpoc|enfisema|pneumon\w*|pulmon\w*|pulmao|pulmoes|pleur\w*|bronqui\w*|tuberculos\w*|respirat\w*)\b/, "lungs"],
  [/\b(traque\w*|traqueostom\w*)\b/, "trachea"],
  [/\b(laring\w*|cordas vocais|disfon\w*)\b/, "larynx"],
  [/\b(rinite|sinusit\w*|epistax\w*|nasal)\b/, "nasal_cavity"],
  [/\b(otit\w*|vertig\w*|labirint\w*|vestibul\w*|ouvido)\b/, "inner_ear"],
  [/\b(audiometr\w*|surdez|perda auditiva|hipoacus\w*)\b/, "hearing"],
  [/\b(cardi\w*|coronar\w*|miocard\w*|arritmi\w*|valvopat\w*|endocard\w*|pericard\w*|insuficiencia cardiaca|hipertens\w* arterial|pressao arterial|iam|ecg|eletrocard\w*)\b/, "heart_anatomical"],
  [/\b(hepat\w*|figado|cirros\w*|hipertensao portal)\b/, "liver"],
  [/\b(vesicul\w* biliar|colecist\w*|coledoc\w*|colangit\w*|litias\w* biliar)\b/, "gallbladder"],
  [/\b(esofag\w*|reflux\w*|acalasi\w*)\b/, "esophagus"],
  [/\b(gastr\w*|estomago|ulcera peptica|h pylori|helicobacter)\b/, "stomach"],
  [/\b(apendic\w*)\b/, "appendix"],
  [/\b(reto|retal|hemorroid\w*|proct\w*)\b/, "rectum"],
  [/\b(colon|colit\w*|diverticul\w*|colorret\w*|intestino grosso)\b/, "colon"],
  [/\b(intestin\w* delgad\w*|celiac\w*|crohn|malabsorc\w*|diarre\w*|enterit\w*)\b/, "small_intestine"],
  [/\b(baco|esplen\w*)\b/, "spleen"],
  [/\b(medula ossea|hematopo\w*|mielodisplas\w*|leucem\w*)\b/, "bone_marrow"],
  [/\b(linfonod\w*|linfom\w*|linfaden\w*)\b/, "lymph_node"],
  [/\b(anemi\w*|hemoglobin\w*|coagul\w*|transfus\w*|hemofil\w*|hemostas\w*|trombocit\w*)\b/, "blood"],
  [/\b(medula espin\w*|mielopat\w*|raquimedul\w*)\b/, "spinal_cord"],
  [/\b(cerebel\w*|ataxia)\b/, "cerebellum"],
  [/\b(neuron\w*|neuropat\w*|neuromuscul\w*)\b/, "neuron_anatomical"],
  [/\b(encefal\w*|cerebr\w*|epilep\w*|convuls\w*|mening\w*|avc|demenc\w*|parkinson|cefale\w*|enxaquec\w*)\b/, "brain_anatomical"],
  [/\b(retina\w*|retinopat\w*|macula)\b/, "retina"],
  [/\b(glaucom\w*|catarat\w*|ocular\w*|olho\w*|uveit\w*)\b/, "eye_anatomical"],
  [/\b(fratura\w* de femur|femur|femoral)\b/, "femur"],
  [/\b(lombar\w*|lombalg\w*|vertebr\w*)\b/, "lumbar_vertebra"],
  [/\b(artrit\w*|artros\w*|articul\w*|reumat\w*|gota)\b/, "joint"],
  [/\b(muscul\w*|miopat\w*|rabdomiol\w*)\b/, "skeletal_muscle"],
  [/\b(fratur\w*|osteopor\w*|osteomiel\w*|osso\w*)\b/, "bone"],
  [/\b(dermat\w*|eczema\w*|psorias\w*|pele|cutan\w*|melanom\w*)\b/, "skin_section"],
  [/\b(imuniz\w*|vacin\w*)\b/, "vaccine"],
  [/\b(imunolog\w*|autoimun\w*|imunodefic\w*|hipersensib\w*)\b/, "immune"],
  [/\b(genetic\w*|cromossom\w*|cariotip\w*|dna)\b/, "genetics"],
  [/\b(farmac\w*|medicament\w*|antibiot\w*|toxicolog\w*)\b/, "medicines"],
  [/\b(nutri\w*|obesid\w*|aliment\w*)\b/, "nutrition"],
  [/\b(epidemiol\w*|sus|saude coletiva|prevenc\w*|profilax\w*)\b/, "prevention"],
  [/\b(oncolog\w*|neoplasi\w*|cancer\w*|tumor\w*)\b/, "microscope"],
  [/\b(infect\w*|microbiol\w*|parasit\w*|seps\w*|bacter\w*|viral\w*)\b/, "microbiology"],
  [/\b(trauma\w*|urgenc\w*|emergenc\w*|reanim\w*|ressuscit\w*)\b/, "emergency"],
];
const areas: readonly Rule[] = [
  [/\b(medicina legal|pericia\w* medic\w*|medicina forense)\b/, "medical_record"],
  [/\b(cardiol\w*|cardiovascular)\b/, "heart_anatomical"],
  [/\b(nefrol\w*|urolog\w*)\b/, "kidneys"],
  [/\b(pneumol\w*|pneumo)\b/, "lungs"],
  [/\b(mastol\w*)\b/, "breast_anatomical"],
  [/\b(ginecol\w*|gineco)\b/, "uterus"],
  [/\b(obstetr\w*)\b/, "gestante"],
  [/\b(pediatr\w*|neonat\w*)\b/, "baby"],
  [/\b(hepatol\w*)\b/, "liver"],
  [/\b(gastroenterol\w*|gastroentero|gastro)\b/, "stomach"],
  [/\b(neurol\w*|neurocir\w*|neuroanatom\w*)\b/, "brain_anatomical"],
  [/\b(psiquiatr\w*|saude mental)\b/, "brain"],
  [/\b(hematol\w*)\b/, "blood"],
  [/\b(ortop\w*)\b/, "bone"],
  [/\b(reumatol\w*)\b/, "joint"],
  [/\b(dermatol\w*)\b/, "skin_section"],
  [/\b(oftalmol\w*)\b/, "eye_anatomical"],
  [/\b(otorrino\w*|otolog\w*)\b/, "inner_ear"],
  [/\b(endocrin\w*)\b/, "lab"],
  [/\b(cirurg\w*|anestesi\w*)\b/, "surgery"],
  [/\b(radiol\w*|diagnostico por imagem)\b/, "imaging"],
  [/\b(medicina nuclear)\b/, "radiation"],
  [/\b(patolog\w*|histolog\w*)\b/, "microscope"],
  [/\b(genetic\w*)\b/, "genetics"],
  [/\b(bioquim\w*|quimic\w*)\b/, "chemistry"],
  [/\b(anatom\w*|fisiolog\w*)\b/, "body"],
  [/\b(infectol\w*|microbiol\w*|parasit\w*)\b/, "microbiology"],
  [/\b(imunolog\w*)\b/, "immune"],
  [/\b(farmac\w*)\b/, "medicines"],
  [/\b(oncolog\w*)\b/, "microscope"],
  [/\b(nutrolog\w*|nutric\w*)\b/, "nutrition"],
  [/\b(intensiv\w*|emergenc\w*|urgenc\w*)\b/, "emergency"],
  [/\b(saude coletiva|medicina preventiva|epidemiol\w*|medicina de familia)\b/, "prevention"],
  [/\b(reabilita\w*|fisioter\w*)\b/, "rehabilitation"],
  [/\b(clinica medica|semiolog\w*|medicina interna|acupuntur\w*)\b/, "clinical"],
];
function match(value: string | undefined, rules: readonly Rule[]) {
  const name = normalize(value ?? "");
  if (generic.test(name)) return undefined;
  return rules.find(([pattern]) => pattern.test(name))?.[1];
}

export function semanticDeckIcon(meta: SemanticDeckMetadata, fallback: StudyIconId): StudyIconId {
  // Specific leaf names beat broad classification. Explicit narrow canonical
  // subjects beat generic/introductory leaf names. Area fallback and path clues
  // are consulted only after these; unclassified folders remain generic.
  const leaf = meta.title.split("::").at(-1) ?? meta.title;
  const broadLeaf = /^(?:curso de |revisao de )?(?:cardiologia|obstetricia|dermatologia|infectologia|farmacologia|genetica|imunologia|oncologia|nutrologia|mastologia|ginecologia|pneumologia|nefrologia|neurologia|pediatria|gastroenterologia|hematologia|ortopedia|reumatologia|oftalmologia|otorrinolaringologia)(?: geral)?$/.test(normalize(leaf));
  const named = (broadLeaf ? undefined : match(leaf, topics)) ?? match(meta.subject, topics);
  if (named) return named;
  const classified = match(meta.area, areas) ?? match(meta.subject, areas);
  if (classified) return classified;
  const byTitle = match(leaf, areas);
  if (byTitle) return byTitle;
  for (const part of [...(meta.path ?? [])].reverse()) {
    if (/^\[Caderno origem /i.test(part)) continue;
    const icon = match(part, topics) ?? match(part, areas);
    if (icon) return icon;
  }
  return fallback;
}
