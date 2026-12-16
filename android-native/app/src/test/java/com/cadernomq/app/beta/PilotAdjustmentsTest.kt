package com.cadernomq.app.beta

import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PilotAdjustmentsTest {
    @Test
    fun previewHasAlternativesWhileFullFiltersStillReachTheLastPage() = runBlocking {
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val path = checkNotNull(request.requestUrl)
                    val offset = path.queryParameter("offset")?.toInt() ?: 0
                    val body = if (path.encodedPath == "/rest/v1/public_questions") {
                        val select = path.queryParameter("select").orEmpty()
                        check("explanation" !in select && "images" !in select)
                        val size = minOf(200, 405 - offset)
                        (offset until offset + size).joinToString(",", "[", "]") {
                            """{"id":"$it","statement":"Questão $it","options":[{"letter":"A","text":"Uma"},{"letter":"B","text":"Duas"}],"answer":"B","ano":${if (it == 404) 2026 else 2024}}"""
                        }
                    } else "[]"
                    return MockResponse().setBody(body).setBodyDelay(8, TimeUnit.MILLISECONDS)
                }
            }
            val api = SupabaseApi(server.url("/").toString().trimEnd('/'), "fixture")
            val session = SupabaseSession("access", "refresh", SupabaseUser("owner", "fixture@example.test"))
            var preview: QuestionCatalog? = null
            val final = api.readQuestions(session, QuestionBank.Public) { preview = it }
            assertNotNull(preview)
            assertFalse(preview!!.complete)
            assertEquals(200, preview!!.questions.size)
            assertEquals(listOf("Uma", "Duas"), preview!!.questions.first().answers)
            assertEquals(listOf("public/404"), bankQuestionIds(QuestionBank.Public,
                BankFilters(years = setOf("2026")), final.questions, final.attempts))
            assertTrue(final.complete)
        }
    }

    @Test
    fun rendersStructuredLegacyCommentsAndPreservesMathematicalSymbols() {
        val content = """
            **Resumo do conteúdo:** Um total ≥ 50%.
            **Resolução:** **C)** Correta. **A)** Incorreta.
            **Atenção:** Use <u>2 × 3</u>.
            **Fontes consultadas:** [Caderno](https://example.test/caderno).
        """.trimIndent()
        val sections = commentSections(content)
        assertEquals(listOf("Resumo do conteúdo", "Resolução", "Atenção", "Fontes consultadas"),
            sections.map(CommentSection::title))
        assertEquals(listOf("C) Correta.", "A) Incorreta."), sections[1].lines.map { richCommentLine(it).text })
        assertEquals("Use 2 × 3.", richCommentLine(sections[2].lines.single()).text)
        assertEquals("Um total ≥ 50%.", richCommentLine(sections[0].lines.single()).text)
        assertEquals("Caderno.", richCommentLine(sections[3].lines.single()).text)
    }

    @Test
    fun splitsStoredComplementsWithoutEditingTheCard() {
        val stored = StudyCard("1", "", "Frente", "Principal\n\n**Complemento:** Detalhes.", "Detalhes.")
        val shown = stored.displayBack()
        assertEquals("Principal", shown.answer)
        assertEquals("Detalhes.", shown.complement)
        assertTrue(stored.answer.contains("Complemento"))
        assertEquals("Principal × 2", stored.copy(answer = "Principal × 2").displayBack().answer)
    }

    @Test
    fun highlightRemovalUsesWebRangesAndKeepsOtherLegacyFields() {
        val fields = mapOf("s" to "ABCDE", "A" to "ABCDE outra")
        val edited = editMarks(listOf("ABCDE"), fields, "s", androidx.compose.ui.text.TextRange(1, 4), MarkColor.Red)
        assertEquals(listOf("A:0:5:yellow", "s:0:1:yellow", "s:1:4:red", "s:4:5:yellow"), edited)
        val removed = editMarks(edited, fields, "s", androidx.compose.ui.text.TextRange(2, 3), null)
        assertEquals(listOf("A:0:5:yellow", "s:0:1:yellow", "s:1:2:red", "s:3:4:red", "s:4:5:yellow"), removed)
    }
}
