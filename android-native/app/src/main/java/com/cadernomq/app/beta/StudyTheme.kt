package com.cadernomq.app.beta

import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign

import androidx.compose.foundation.background
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Path
import androidx.compose.foundation.layout.BoxScope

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

internal val Graphite = Color(0xFF121214)
internal val Panel = Color(0xFF1E1E24)
internal val Edge = Color(0xFF40343E)
internal val Ink = Color(0xFFF4F4F6)
internal val Muted = Color(0xFFC2B7BE)
internal val Red = Color(0xFFCB2537)
internal val Wine = Color(0xFF45232E)
internal val ActiveWine = Color(0xFF702438)
internal val Accent = Color(0xFFFF7479)

@Composable
internal fun StudyTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Accent,
            onPrimary = Graphite,
            secondaryContainer = ActiveWine,
            onSecondaryContainer = Ink,
            surfaceContainer = Panel,
            surfaceContainerHigh = Color(0xFF28252B),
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
internal fun Title(text: String, size: Int, modifier: Modifier = Modifier, color: Color = Ink,
    align: TextAlign = TextAlign.Start) {
    Text(
        text = text,
        modifier = modifier,
        color = color,
        textAlign = align,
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
        shape = RoundedCornerShape(16.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = Red,
            contentColor = Color.White,
            disabledContainerColor = Edge,
            disabledContentColor = Muted,
        ),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
        if (glyph != null) {
            Spacer(Modifier.width(10.dp))
            LineIcon(glyph, Color.White, Modifier.size(18.dp))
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
    Calendar("M4,6 H20 V21 H4 Z M8,3 V8 M16,3 V8 M4,11 H20"),
    OpenBook("M12,19 Q8,16 3,18 V5 Q8,3 12,6 Q16,3 21,5 V18 Q16,16 12,19 Z M12,6 V19"),
    Layers("M3,9 L12,4 L21,9 L12,14 Z M3,13 L12,18 L21,13 M6,17 L12,21 L18,17"),
    Cards("M8,6 L19,4 L22,16 L18,17 M4,8 L16,10 L14,21 L2,19 Z"),
    Filter("M3,5 H21 L15,12 V18 L10,21 V12 Z"),
    Folder("M3,6 H10 L12,8 H21 V20 H3 Z"),
    People("M9,11 a3,3 0,1 0,0,-6 a3,3 0,1 0,0,6 M2,20 V18 Q2,14 9,14 Q16,14 16,18 V20 M17,5 Q23,8 17,11 M19,14 Q22,15 22,19"),
    Target("M12,3 V6 M12,18 V21 M3,12 H6 M18,12 H21 M6,12 a6,6 0,1 0,12,0 a6,6 0,1 0,-12,0"),
    Bookmark("M7,4 H17 V20 L12,16 L7,20 Z"),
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

internal fun Modifier.editorialSurface(radius: Int = 18) = clip(RoundedCornerShape(radius.dp)).drawWithContent {
    drawRect(Brush.linearGradient(listOf(Color(0xFF542333), Color(0xFF24171E))))
    val ribbon = Path().apply {
        moveTo(0f, size.height)
        cubicTo(size.width * .46f, size.height * .93f, size.width * .61f, size.height * .29f, size.width, size.height * .24f)
        lineTo(size.width, size.height)
        close()
    }
    drawPath(ribbon, Brush.horizontalGradient(listOf(Color(0xFF342029), Color(0xFF712739))))
    drawContent()
}

@Composable
internal fun StudyHighlight(
    title: String, illustration: Int, modifier: Modifier = Modifier, eyebrow: String? = null,
    detail: String? = null, action: String? = null, onAction: (() -> Unit)? = null,
    feature: Boolean = false,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = if (feature) 196.dp else 122.dp)
            .editorialSurface().padding(start = 13.dp, top = 10.dp, end = 6.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            eyebrow?.let { Text(it, color = Ink, style = MaterialTheme.typography.bodySmall) }
            Title(title, if (feature) 34 else 26)
            detail?.let { Text(it, color = Ink, style = MaterialTheme.typography.bodySmall) }
            if (action != null && onAction != null) {
                Button(onClick = onAction, shape = RoundedCornerShape(24.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Color.White),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
                    Text(action, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(5.dp))
                    LineIcon(Glyph.Arrow, Color.White, Modifier.size(14.dp))
                }
            }
        }
        Image(painterResource(illustration), null,
            Modifier.weight(if (feature) .98f else .74f).height(if (feature) 166.dp else 99.dp), contentScale = ContentScale.Fit)
    }
}

@Composable
internal fun <T> Segments(items: List<T>, current: T, label: (T) -> String, onSelect: (T) -> Unit) {
    val shell = RoundedCornerShape(20.dp)
    Surface(shape = shell, color = Panel, border = BorderStroke(1.dp, Edge)) {
        Row(Modifier.fillMaxWidth().selectableGroup().padding(2.dp)) {
            items.forEach { item ->
                val selected = current == item
                Box(
                    Modifier.weight(1f).heightIn(min = 40.dp).clip(shell)
                        .background(if (selected) ActiveWine else Color.Transparent)
                        .selectable(selected, role = Role.Tab, onClick = { onSelect(item) }).padding(3.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(label(item), color = if (selected) Ink else Muted, textAlign = TextAlign.Center,
                        style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}
