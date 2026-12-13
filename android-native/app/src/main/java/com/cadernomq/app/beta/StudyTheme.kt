package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val Graphite = Color(0xFF1A181C)
internal val Panel = Color(0xFF242127)
internal val Edge = Color(0xFF403941)
internal val Ink = Color(0xFFF8F1EB)
internal val Muted = Color(0xFFC2B7BE)
internal val Red = Color(0xFFEF343B)
internal val Accent = Color(0xFFFF7479)

@Composable
internal fun StudyTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Accent,
            onPrimary = Graphite,
            background = Graphite,
            onBackground = Ink,
            surface = Panel,
            onSurface = Ink,
            onSurfaceVariant = Muted,
            outline = Edge,
        ),
        content = content,
    )
}

@Composable
internal fun Title(text: String, size: Int, modifier: Modifier = Modifier, color: Color = Ink) {
    Text(
        text = text,
        modifier = modifier,
        color = color,
        style = TextStyle(
            fontFamily = FontFamily.Serif,
            fontWeight = FontWeight.Bold,
            fontSize = size.sp,
            lineHeight = (size * 1.10).sp,
            letterSpacing = (-0.025 * size).sp,
        ),
    )
}

@Composable
internal fun Caption(text: String, color: Color = Muted, modifier: Modifier = Modifier) {
    Text(
        text = text,
        modifier = modifier,
        color = color,
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.Bold,
        letterSpacing = 1.45.sp,
    )
}

@Composable
internal fun PrimaryAction(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    glyph: Glyph? = null,
) {
    Button(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().heightIn(min = 50.dp),
        enabled = enabled,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = Red,
            contentColor = Color(0xFF180408),
            disabledContainerColor = Edge,
            disabledContentColor = Muted,
        ),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
        if (glyph != null) {
            Spacer(Modifier.width(10.dp))
            LineIcon(glyph, Color(0xFF180408), Modifier.size(18.dp))
        }
    }
}

@Composable
internal fun PanelCard(
    modifier: Modifier = Modifier,
    color: Color = Panel,
    border: Color = Edge,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = color,
        shape = RoundedCornerShape(18.dp),
        border = BorderStroke(1.dp, border),
    ) {
        Column(Modifier.padding(18.dp), content = content)
    }
}

internal enum class Glyph(val path: String) {
    Home("M3,10 L12,3 L21,10 V21 H15 V14 H9 V21 H3 Z"),
    Library("M4,5 H7 V20 H4 Z M10,4 H13 V20 H10 Z M16,6 L19,5 L23,19 L20,20 Z"),
    Bank("M4,3 H17 L20,6 V21 H4 Z M15,3 V8 H20 M8,12 H16 M8,16 H16"),
    More("M4,12 a1,1 0,1 0,2,0 a1,1 0,1 0,-2,0 M11,12 a1,1 0,1 0,2,0 a1,1 0,1 0,-2,0 M18,12 a1,1 0,1 0,2,0 a1,1 0,1 0,-2,0"),
    Arrow("M4,12 H20 M13,5 L20,12 L13,19"),
    Back("M20,12 H4 M11,5 L4,12 L11,19"),
    Stack("M12,3 L21,8 L12,13 L3,8 Z M3,12 L12,17 L21,12 M3,16 L12,21 L21,16"),
    Check("M4,12 L9,17 L20,6"),
    Expand("M9,4 H4 V9 M15,4 H20 V9 M20,15 V20 H15 M4,15 V20 H9"),
    Close("M5,5 L19,19 M19,5 L5,19"),
    Plus("M6,12 H18 M12,6 V18"),
    Minus("M6,12 H18"),
    Down("M5,9 L12,16 L19,9"),
}

@Composable
internal fun LineIcon(glyph: Glyph, color: Color, modifier: Modifier = Modifier) {
    val path = remember(glyph) { PathParser().parsePathString(glyph.path).toPath() }
    Canvas(modifier) {
        scale(size.width / 24f, size.height / 24f, Offset.Zero) {
            drawPath(path, color, style = Stroke(1.7f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

@Composable
internal fun StudyMeter(fraction: Float, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val stroke = size.height
        val start = Offset(stroke / 2, size.height / 2)
        val end = Offset(size.width - stroke / 2, size.height / 2)
        drawLine(Edge, start, end, stroke, StrokeCap.Round)
        if (fraction > 0f) {
            val progress = Offset(start.x + (end.x - start.x) * fraction.coerceAtMost(1f), start.y)
            drawLine(Accent, start, progress, stroke, StrokeCap.Round)
        }
    }
}
