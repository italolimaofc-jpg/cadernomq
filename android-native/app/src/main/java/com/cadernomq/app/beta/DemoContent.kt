package com.cadernomq.app.beta

internal const val CLINIC = "Clínica médica"
internal const val FOUNDATIONS = "Ciências básicas"
internal const val CARDIO = "Cardiologia"
internal const val NEURO = "Neuroanatomia"
internal const val RESPIRATORY = "Fisiologia respiratória"
internal const val RENAL = "Fisiologia renal"

private val heartImage = CardImage(R.drawable.heart_chambers, "Esquema das quatro câmaras cardíacas", resourceName = "heart_chambers")
private val brainImage = CardImage(R.drawable.cerebral_lobes, "Vista lateral do hemisfério cerebral", resourceName = "cerebral_lobes")

internal val annotatedDeck = Deck(
    id = "lab-anatomia",
    title = "Anatomia com setas",
    description = "2 imagens · 8 marcações",
    cover = Cover.Neuron,
    cards = emptyList(),
    area = FOUNDATIONS,
    subject = NEURO,
    diagrams = listOf(
        Diagram("coracao", heartImage, listOf(
            Mark("heart-mark-1", 1, "Átrio direito", DiagramPoint(.37f, .33f), DiagramMask(.02f, .08f, .28f, .19f)),
            Mark("heart-mark-2", 2, "Átrio esquerdo", DiagramPoint(.56f, .34f), DiagramMask(.70f, .07f, .28f, .19f)),
            Mark("heart-mark-3", 3, "Ventrículo direito", DiagramPoint(.40f, .61f), DiagramMask(.02f, .72f, .28f, .21f)),
            Mark("heart-mark-4", 4, "Ventrículo esquerdo", DiagramPoint(.57f, .64f), DiagramMask(.69f, .72f, .29f, .21f)),
        )),
        Diagram("encefalo", brainImage, listOf(
            Mark("brain-mark-1", 1, "Lobo frontal", DiagramPoint(.34f, .37f), DiagramMask(.02f, .05f, .28f, .19f)),
            Mark("brain-mark-2", 2, "Lobo parietal", DiagramPoint(.56f, .32f), DiagramMask(.69f, .05f, .29f, .19f)),
            Mark("brain-mark-3", 3, "Lobo temporal", DiagramPoint(.49f, .61f), DiagramMask(.02f, .76f, .28f, .19f)),
            Mark("brain-mark-4", 4, "Lobo occipital", DiagramPoint(.70f, .49f), DiagramMask(.69f, .76f, .29f, .19f)),
        )),
    ),
)

internal val builtInDecks = demoDecks.map { deck ->
    val area = if (deck.id == "neuroanatomia" || deck.id == "renal") FOUNDATIONS else CLINIC
    val cards = deck.cards.map { card ->
        when (card.id) {
            "cardio-2" -> card.copy(image = heartImage.copy(description = card.image?.description ?: heartImage.description))
            "neuro-2" -> card.copy(image = brainImage.copy(description = card.image?.description ?: brainImage.description))
            "cardio-3" -> card.copy(backImage = heartImage)
            else -> card
        }
    }
    deck.copy(area = area, cards = cards)
} + annotatedDeck

internal val questions = withBankExamples(listOf(
    DemoQuestion(
        "q-mitral", QuestionBank.Mine, CLINIC, CARDIO,
        "Qual valva cardíaca separa o átrio esquerdo do ventrículo esquerdo?",
        listOf("Valva tricúspide", "Valva mitral", "Valva pulmonar", "Valva aórtica"),
        1,
        "A mitral é a valva atrioventricular esquerda. Suas duas cúspides explicam o nome bicúspide.",
        ExplanationTable(listOf("Valva", "Localização"), listOf(
            listOf("Mitral", "Átrio esquerdo → ventrículo esquerdo"),
            listOf("Tricúspide", "Átrio direito → ventrículo direito"),
            listOf("Aórtica", "Ventrículo esquerdo → aorta"),
            listOf("Pulmonar", "Ventrículo direito → tronco pulmonar"),
        )),
    ),
    DemoQuestion(
        "q-circulacao", QuestionBank.Mine, CLINIC, CARDIO,
        "Durante uma aula de anatomia, um grupo acompanha o trajeto de uma hemácia. " +
            "O ponto de partida é um capilar pulmonar logo após a troca gasosa. " +
            "Para responder, acompanhe o fluxo até a primeira câmara cardíaca, antes de o sangue atravessar uma valva atrioventricular. " +
            "Considere a circulação normal de um adulto e identifique, respectivamente, os vasos que levam o sangue até o coração e a primeira câmara que o recebe.",
        listOf("Artérias pulmonares e átrio direito", "Veias cavas e átrio direito", "Veias pulmonares e átrio esquerdo", "Aorta e ventrículo esquerdo"),
        2,
        "As veias pulmonares levam ao átrio esquerdo o sangue que passou pelos capilares pulmonares. A mitral é atravessada na etapa seguinte.",
    ),
    DemoQuestion(
        "q-camara", QuestionBank.Public, CLINIC, CARDIO,
        "No esquema em vista anterior, qual câmara está destacada em vermelho?",
        listOf("Átrio esquerdo", "Ventrículo direito", "Átrio direito", "Ventrículo esquerdo"),
        3,
        "O ventrículo esquerdo impulsiona o sangue para a aorta. Em vista anterior, o lado esquerdo anatômico aparece à direita de quem observa.",
        image = heartImage,
    ),
    DemoQuestion(
        "q-aorta", QuestionBank.Public, CLINIC, CARDIO,
        "Qual vaso recebe diretamente o sangue ejetado pelo ventrículo esquerdo?",
        listOf("Aorta", "Veia cava superior", "Tronco pulmonar", "Veia pulmonar"),
        0,
        "O sangue atravessa a valva aórtica e entra na aorta.",
    ),
    DemoQuestion(
        "q-optico", QuestionBank.Mine, FOUNDATIONS, NEURO,
        "Qual par craniano conduz informação visual da retina?",
        listOf("II, óptico", "III, oculomotor", "V, trigêmeo", "VII, facial"),
        0,
        "O nervo óptico é o segundo par craniano. O oculomotor participa dos movimentos oculares.",
    ),
    DemoQuestion(
        "q-occipital", QuestionBank.Public, FOUNDATIONS, NEURO,
        "Em qual lobo está o córtex visual primário?",
        listOf("Frontal", "Temporal", "Occipital", "Parietal"),
        2,
        "O córtex visual primário fica no lobo occipital, junto ao sulco calcarino.",
        image = brainImage,
    ),
    DemoQuestion(
        "q-diafragma", QuestionBank.Mine, CLINIC, RESPIRATORY,
        "Qual é o principal músculo da inspiração em repouso?",
        listOf("Diafragma", "Reto abdominal", "Masseter", "Quadríceps"),
        0,
        "A contração do diafragma aumenta o volume da cavidade torácica durante a inspiração.",
    ),
    DemoQuestion(
        "q-nefron", QuestionBank.Public, FOUNDATIONS, RENAL,
        "Qual é a unidade funcional do rim?",
        listOf("Alvéolo", "Sarcomero", "Néfron", "Axônio"),
        2,
        "O néfron inclui um corpúsculo renal e os túbulos renais.",
    ),
))

internal val topics = questions.map { TopicFilter(it.area, it.subject) }.distinct()

internal val summaries = listOf(
    StudySummary("s-cardio", "Trajeto do sangue pelo coração", CLINIC, CARDIO, listOf(
        "O sangue chega pelo sistema venoso ao átrio direito. Passa pela tricúspide, alcança o ventrículo direito e segue pelo tronco pulmonar.",
        "O sangue que retorna dos pulmões entra no átrio esquerdo pelas veias pulmonares. Ele cruza a mitral e é ejetado pelo ventrículo esquerdo para a aorta.",
    )),
    StudySummary("s-neuro", "Córtex visual e vias ópticas", FOUNDATIONS, NEURO, listOf(
        "A informação visual deixa a retina pelo nervo óptico, cruza parcialmente no quiasma e segue pelos tratos ópticos.",
        "O córtex visual primário está no lobo occipital, ao redor do sulco calcarino.",
    )),
    StudySummary("s-resp", "Ventilação e trocas gasosas", CLINIC, RESPIRATORY, listOf(
        "Na inspiração em repouso, a contração do diafragma aumenta o volume torácico.",
        "A difusão de gases ocorre na interface entre os alvéolos e os capilares pulmonares.",
    )),
    StudySummary("s-renal", "Corpúsculo renal e túbulos", FOUNDATIONS, RENAL, listOf(
        "A filtração glomerular ocorre no corpúsculo renal. O filtrado segue da cápsula de Bowman para o túbulo proximal.",
        "A reabsorção tubular devolve parte do que foi filtrado à circulação.",
    )),
)

internal data class ExamTask(val id: String, val title: String, val tasks: List<Pair<String, String>>)

internal val examTasks = listOf(
    ExamTask("anatomia", "Prova de anatomia", listOf(
        "anatomia-cardio" to "Revisar câmaras e valvas",
        "anatomia-neuro" to "Refazer vias ópticas",
        "anatomia-lista" to "Resolver o caderno da prova",
    )),
)

internal val demoPublications = listOf(
    Publication("public-deck", DEMO_B, "Atlas de anatomia com setas", annotatedDeck.id, deck = annotatedDeck),
    Publication("public-summary", DEMO_B, "Trajeto do sangue pelo coração", summaries.first().id, summary = summaries.first()),
    Publication("public-notebook", DEMO_B, "Questões públicas de anatomia", "b-anatomia", publicQuestions = listOf("q-camara", "q-occipital")),
)

internal val seededNotebook = QuestionNotebook("prova-anatomia", "Prova de anatomia", listOf("q-mitral", "q-camara", "q-optico"))
