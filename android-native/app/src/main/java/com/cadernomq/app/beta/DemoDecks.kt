package com.cadernomq.app.beta

internal val demoDecks = listOf(
    Deck(
        id = "cardiologia",
        title = "Cardiologia",
        description = "Câmaras, valvas e circulação",
        cover = Cover.Heart,
        cards = listOf(
            StudyCard(
                "cardio-1", "Anatomia cardíaca",
                "Qual valva separa o átrio esquerdo do ventrículo esquerdo?",
                "Valva mitral.",
                "Também chamada de bicúspide, possui dois folhetos.",
            ),
            StudyCard(
                "cardio-2", "Anatomia cardíaca",
                "Qual câmara está destacada em vermelho?",
                "Ventrículo esquerdo.",
                "A câmara impulsiona o sangue para a aorta. No esquema em vista anterior, o lado esquerdo anatômico aparece à direita de quem observa.",
                CardImage(R.drawable.heart_chambers, "Esquema das quatro câmaras cardíacas, com uma câmara inferior destacada em vermelho."),
            ),
            StudyCard(
                "cardio-3", "Circulação",
                "Quais vasos trazem o sangue dos pulmões ao átrio esquerdo?",
                "Veias pulmonares.",
            ),
            StudyCard(
                "cardio-4", "Anatomia cardíaca",
                "Quais valvas ficam na saída dos ventrículos?",
                "Valvas aórtica e pulmonar.",
                "A aórtica fica na saída do ventrículo esquerdo e a pulmonar, na do direito.",
            ),
        ),
    ),
    Deck(
        id = "neuroanatomia",
        title = "Neuroanatomia",
        description = "Nervos, lobos e vias motoras",
        cover = Cover.Neuron,
        cards = listOf(
            StudyCard(
                "neuro-1", "Nervos cranianos",
                "Qual nervo craniano está relacionado à visão?",
                "Nervo óptico (II par craniano).",
            ),
            StudyCard(
                "neuro-2", "Córtex cerebral",
                "Qual lobo está destacado em lilás?",
                "Lobo occipital.",
                "O lobo occipital abriga o córtex visual primário, localizado ao redor do sulco calcarino.",
                CardImage(R.drawable.cerebral_lobes, "Vista lateral do hemisfério cerebral, com uma região posterior destacada em lilás."),
            ),
            StudyCard(
                "neuro-3", "Vias motoras",
                "Em que parte do tronco encefálico ocorre a decussação das pirâmides?",
                "Na porção caudal do bulbo.",
                "É onde cruza a maior parte das fibras do trato corticoespinal.",
            ),
            StudyCard(
                "neuro-4", "Córtex cerebral",
                "Qual giro contém o córtex motor primário?",
                "Giro pré-central.",
            ),
        ),
    ),
    Deck(
        id = "respiratoria",
        title = "Fisiologia respiratória",
        description = "Ventilação e trocas gasosas",
        cover = Cover.Lungs,
        cards = listOf(
            StudyCard(
                "resp-1", "Ventilação",
                "Qual é o principal músculo da inspiração em repouso?",
                "Diafragma.",
                "Ao contrair, ele desce e aumenta o volume da cavidade torácica.",
            ),
            StudyCard(
                "resp-2", "Trocas gasosas",
                "Onde ocorre a troca gasosa entre o ar e o sangue?",
                "Na interface entre alvéolos e capilares pulmonares.",
            ),
            StudyCard(
                "resp-3", "Ventilação",
                "Qual célula produz o surfactante pulmonar?",
                "Pneumócito tipo II.",
                "O surfactante diminui a tensão superficial alveolar.",
            ),
        ),
    ),
    Deck(
        id = "renal",
        title = "Fisiologia renal",
        description = "Filtração e função tubular",
        cover = Cover.Kidney,
        cards = listOf(
            StudyCard(
                "renal-1", "Néfron",
                "Qual é a unidade funcional do rim?",
                "Néfron.",
                "O néfron inclui o corpúsculo renal e os túbulos renais.",
            ),
            StudyCard(
                "renal-2", "Filtração",
                "Onde o filtrado glomerular é coletado inicialmente?",
                "No espaço da cápsula de Bowman.",
            ),
            StudyCard(
                "renal-3", "Função tubular",
                "Qual segmento reabsorve a maior parte do sódio filtrado?",
                "Túbulo proximal.",
            ),
        ),
    ),
)
