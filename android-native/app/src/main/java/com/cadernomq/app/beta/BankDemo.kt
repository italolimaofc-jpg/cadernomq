package com.cadernomq.app.beta

private data class BankExample(
    val area: String, val subject: String, val query: String, val answer: String,
    val distractors: List<String>, val statement: String, val falseStatement: String,
)

private val series = listOf(
    BankExample(CLINIC, CARDIO, "Em qual vaso desembocam as veias do coração por meio do seio coronário?",
        "Átrio direito", listOf("Átrio esquerdo", "Aorta", "Tronco pulmonar"),
        "O seio coronário desemboca no átrio direito.", "O seio coronário desemboca no átrio esquerdo."),
    BankExample(CLINIC, CARDIO, "Qual estrutura inicia o ritmo sinusal?",
        "Nó sinoatrial", listOf("Nó atrioventricular", "Feixe de His", "Valva aórtica"),
        "O nó sinoatrial está no átrio direito.", "O nó sinoatrial está no ventrículo esquerdo."),
    BankExample(CLINIC, CARDIO, "Qual valva separa o átrio direito do ventrículo direito?",
        "Tricúspide", listOf("Mitral", "Aórtica", "Pulmonar"),
        "A tricúspide é a valva atrioventricular direita.", "A tricúspide é a valva atrioventricular esquerda."),
    BankExample(CLINIC, CARDIO, "Qual vaso recebe diretamente o sangue do ventrículo direito?",
        "Tronco pulmonar", listOf("Aorta", "Veia cava inferior", "Veia pulmonar"),
        "A valva pulmonar está na saída do ventrículo direito.", "A valva aórtica está na saída do ventrículo direito."),
    BankExample(FOUNDATIONS, NEURO, "Qual lobo contém o giro pré-central?",
        "Frontal", listOf("Temporal", "Parietal", "Occipital"),
        "O giro pré-central contém o córtex motor primário.", "O giro pré-central contém o córtex visual primário."),
    BankExample(FOUNDATIONS, NEURO, "Qual estrutura conecta os hemisférios cerebrais por fibras comissurais?",
        "Corpo caloso", listOf("Hipófise", "Quarto ventrículo", "Bulbo"),
        "O corpo caloso é uma comissura cerebral.", "O corpo caloso é uma glândula endócrina."),
    BankExample(FOUNDATIONS, NEURO, "Em qual lobo está o giro pós-central?",
        "Parietal", listOf("Frontal", "Temporal", "Occipital"),
        "O giro pós-central contém o córtex somatossensorial primário.", "O giro pós-central está no lobo temporal."),
    BankExample(FOUNDATIONS, NEURO, "Qual cavidade está entre a ponte e o cerebelo?",
        "Quarto ventrículo", listOf("Ventrículo lateral", "Terceiro ventrículo", "Átrio esquerdo"),
        "O quarto ventrículo se situa entre o tronco encefálico e o cerebelo.", "O quarto ventrículo se situa entre os lobos frontais."),
    BankExample(CLINIC, RESPIRATORY, "Que estrutura conduz ar da laringe até os brônquios principais?",
        "Traqueia", listOf("Esôfago", "Alvéolo", "Pleura"),
        "A traqueia se divide em dois brônquios principais.", "A traqueia conduz alimentos até o estômago."),
    BankExample(CLINIC, RESPIRATORY, "Que membrana reveste diretamente a superfície pulmonar?",
        "Pleura visceral", listOf("Pleura parietal", "Pericárdio", "Peritônio"),
        "A pleura visceral recobre a superfície do pulmão.", "A pleura parietal recobre diretamente o pulmão."),
    BankExample(CLINIC, RESPIRATORY, "Que célula alveolar tem papel principal na difusão gasosa?",
        "Pneumócito tipo I", listOf("Hemácia", "Pneumócito tipo II", "Condrócito"),
        "Os pneumócitos tipo I são células pavimentosas.", "Os pneumócitos tipo I produzem a maior parte do surfactante."),
    BankExample(CLINIC, RESPIRATORY, "Como se chama o ar que permanece após expiração máxima?",
        "Volume residual", listOf("Volume corrente", "Capacidade vital", "Reserva inspiratória"),
        "O volume residual permanece após a expiração máxima.", "A expiração máxima elimina todo o ar dos pulmões."),
    BankExample(FOUNDATIONS, RENAL, "Que vaso leva sangue ao glomérulo?",
        "Arteríola aferente", listOf("Arteríola eferente", "Veia renal", "Ureter"),
        "A arteríola aferente conduz sangue ao glomérulo.", "A arteríola eferente conduz sangue ao glomérulo."),
    BankExample(FOUNDATIONS, RENAL, "Que estrutura conduz a urina da pelve renal até a bexiga?",
        "Ureter", listOf("Uretra", "Néfron", "Arteríola aferente"),
        "Cada ureter conduz urina de um rim à bexiga.", "A uretra liga a pelve renal à bexiga."),
    BankExample(FOUNDATIONS, RENAL, "Em que porção do néfron a alça de Henle começa?",
        "Após o túbulo proximal", listOf("No espaço de Bowman", "Após a uretra", "No glomérulo"),
        "O túbulo proximal precede a alça de Henle.", "A alça de Henle precede o túbulo proximal."),
    BankExample(FOUNDATIONS, RENAL, "Qual componente da barreira de filtração glomerular tem pedicelos?",
        "Podócitos", listOf("Pneumócitos", "Condrócitos", "Hemácias"),
        "Os podócitos integram a barreira de filtração glomerular.", "Os pneumócitos integram a barreira de filtração glomerular."),
)

internal fun withBankExamples(original: List<DemoQuestion>): List<DemoQuestion> {
    val initial = original.mapIndexed { index, item ->
        item.copy(
            difficulty = Difficulty.entries[index % Difficulty.entries.size],
            pdf = item.demoPdf(),
            institution = if (item.bank == QuestionBank.Public) institutions[index % 2] else null,
            year = if (item.bank == QuestionBank.Public) 2024 else null,
            labels = listOf(item.subject, "Revisão"),
        )
    }
    val more = QuestionBank.entries.flatMap { bank ->
        (0..1).flatMap { round ->
            series.mapIndexed { index, example -> example.question(bank, index, round) }
        }
    }
    val written = QuestionBank.entries.map { bank ->
        val example = series.first()
        val reference = example.question(bank, 0, 0)
        reference.copy(id = "demo-bank-${bank.name}-written", prompt = "Explique em uma frase: ${example.query}",
            answers = listOf(example.answer), correct = 0, kind = QuestionType.Open)
    }
    return initial + more + written
}

private val institutions = listOf("ENARE", "UNICAMP")
private fun DemoQuestion.demoPdf(): String? =
    if (bank == QuestionBank.Mine) "$subject · Demonstração.pdf" else null

private fun BankExample.question(bank: QuestionBank, index: Int, round: Int): DemoQuestion {
    val variant = when {
        round == 0 -> QuestionType.Closed
        index % 3 == 0 -> QuestionType.TrueFalse
        else -> QuestionType.Judgment
    }
    val options = when (variant) {
        QuestionType.Closed -> (listOf(answer) + distractors).let { values ->
            values.indices.map { values[(it + index) % values.size] }
        }
        QuestionType.Judgment -> listOf("Certo", "Errado")
        else -> listOf("V – V", "V – F", "F – V", "F – F")
    }
    val useTrue = (index + bank.ordinal) % 2 == 0
    val prompt = when (variant) {
        QuestionType.Closed -> query
        QuestionType.Judgment -> "Julgue a afirmativa: ${if (useTrue) statement else falseStatement}"
        else -> "Classifique as afirmativas como verdadeiras ou falsas.\nI. $statement\nII. $falseStatement"
    }
    return DemoQuestion(
        id = "demo-bank-${bank.name}-$round-$index", bank = bank, area = area, subject = subject,
        prompt = prompt, answers = options,
        correct = when (variant) {
            QuestionType.Closed -> options.indexOf(answer)
            QuestionType.Judgment -> if (useTrue) 0 else 1
            else -> 1
        },
        comment = statement, kind = variant, difficulty = Difficulty.entries[index % 3],
        pdf = if (bank == QuestionBank.Mine) "$subject · Demonstração.pdf" else null,
        institution = if (bank == QuestionBank.Public) institutions[index % 2] else null,
        year = if (bank == QuestionBank.Public) 2023 + index % 3 else null,
        labels = if (index % 3 == 0) listOf(subject, "Revisão") else listOf(subject),
    )
}
