package com.cadernomq.app.beta

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.rotate

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

private data class CoverPalette(val background: Color, val line: Color, val mark: Color)

private fun Cover.palette() = when (this) {
    Cover.Heart -> CoverPalette(Color(0xFF40252D), Color(0xFFDC8185), Color(0xFFFFB0AC))
    Cover.Neuron -> CoverPalette(Color(0xFF29283C), Color(0xFFA59ED0), Color(0xFFCFC3F5))
    Cover.Lungs -> CoverPalette(Color(0xFF203135), Color(0xFF83B8B5), Color(0xFFADDEDA))
    Cover.Kidney -> CoverPalette(Color(0xFF382D25), Color(0xFFC7A17F), Color(0xFFE9C29C))
}

private fun Cover.path() = when (this) {
    Cover.Heart -> "M52,85 C46,78 23,64 18,52 C9,32 30,19 44,30 L52,38 " +
        "C64,17 91,25 90,46 C89,64 63,79 52,85 Z M13,55 H36 L42,43 L49,67 " +
        "L59,49 L64,55 H87 M47,29 V19 C47,11 58,9 65,14 L69,18 M54,31 L59,22"
    Cover.Neuron -> "M53,66 C43,75 36,67 32,61 C20,61 15,51 19,40 C15,32 23,23 33,23 " +
        "C36,13 48,12 53,20 C60,12 73,15 76,24 C88,25 92,33 87,42 C92,51 85,62 75,62 " +
        "C70,69 63,73 53,66 Z M53,21 V65 M53,39 C44,39 38,35 36,29 M18,42 C26,39 37,43 40,50 " +
        "M32,61 C34,56 43,55 45,59 M67,24 C70,31 65,37 57,41 M83,40 C76,40 70,42 67,49 " +
        "M76,60 C73,56 68,56 62,59 M60,71 C64,75 65,81 65,86"
    Cover.Lungs -> "M52,14 V37 M45,17 V34 L32,47 M59,17 V34 L72,47 M49,43 C44,31 34,22 27,30 " +
        "C16,40 10,61 14,76 C19,85 42,76 47,66 Z M55,43 C60,31 70,22 77,30 " +
        "C88,40 94,61 90,76 C85,85 62,76 57,66 Z M31,47 L24,62 M31,47 L36,63 M73,47 L67,63 M73,47 L80,62"
    Cover.Kidney -> "M49,44 C55,32 50,17 36,19 C22,21 15,36 17,54 C19,71 29,82 41,77 " +
        "C52,74 48,60 40,57 C35,54 39,48 49,44 Z M55,44 C49,32 54,17 68,19 " +
        "C82,21 89,36 87,54 C85,71 75,82 63,77 C52,74 56,60 64,57 C69,54 65,48 55,44 Z " +
        "M43,52 C52,57 47,74 49,88 M61,52 C52,57 57,74 55,88"
}

@Composable
internal fun CoverArt(cover: Cover, modifier: Modifier = Modifier, saved: Boolean = false, frontal: Boolean = false) {
    val palette = cover.palette()
    val drawing = remember(cover, saved) {
        PathParser().parsePathString(if (saved) "M33,23 H71 V79 L52,67 L33,79 Z" else cover.path()).toPath()
    }
    Canvas(modifier.clip(RoundedCornerShape(12.dp))) {
        drawRect(Brush.linearGradient(listOf(Wine, Graphite)))
        val unit = size.minDimension / 103f
        val width = (if (frontal) 76 else 68) * unit
        val height = 80 * unit
        val left = (size.width - width) * .5f
        val top = (size.height - height) * .42f
        val corner = CornerRadius(5 * unit)
        rotate(if (frontal) 0f else -12f) {
            drawRoundRect(Color.Black.copy(alpha = .45f), Offset(left + 5 * unit, top + 9 * unit), Size(width, height), corner)
            drawRoundRect(palette.background, Offset(left + 2 * unit, top + 6 * unit), Size(width, height), corner)
            drawRoundRect(Color(0xFFCFAD9B), Offset(left + 4 * unit, top + 3 * unit), Size(width - 3 * unit, height + 2 * unit), corner)
            val ribbon = Path().apply {
                moveTo(left + 11 * unit, top + height - 3 * unit)
                lineTo(left + 19 * unit, top + height - 3 * unit)
                lineTo(left + 19 * unit, top + height + 13 * unit)
                lineTo(left + 15 * unit, top + height + 10 * unit)
                lineTo(left + 11 * unit, top + height + 13 * unit)
                close()
            }
            drawPath(ribbon, Red)
            val paper = !saved && cover in setOf(Cover.Neuron, Cover.Lungs)
            val front = if (paper) Color(0xFFF0D5C1) else if (saved) Wine else palette.background
            drawRoundRect(Brush.linearGradient(listOf(front, if (paper) Color(0xFFB98F80) else Color(0xFF301923)),
                start = Offset(left, top), end = Offset(left + width, top + height)),
                Offset(left, top), Size(width, height), corner)
            drawRoundRect(palette.line.copy(alpha = .55f), Offset(left + 3 * unit, top + 3 * unit),
                Size(width - 6 * unit, height - 6 * unit), corner, style = Stroke(unit))
            drawLine(palette.line.copy(alpha = .5f), Offset(left + 7 * unit, top + 4 * unit),
                Offset(left + 7 * unit, top + height - 4 * unit), unit)
            translate(left + 13 * unit, top + 17 * unit) {
                scale(unit * .43f, unit * .43f, Offset.Zero) {
                    drawPath(drawing, if (paper) Wine else if (saved) Ink else palette.mark,
                        style = Stroke(2.0f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                }
            }
        }
    }
}
