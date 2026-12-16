package com.cadernomq.app.beta

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.abs

internal fun swipeDirection(dx: Float, dy: Float, threshold: Float): Int = when {
    abs(dx) < threshold || abs(dx) < abs(dy) * 1.5f -> 0
    dx > 0f -> 1
    else -> -1
}

@Composable
internal fun Modifier.studySwipe(enabled: Boolean = true, onSwipe: (Int) -> Unit): Modifier {
    val action by rememberUpdatedState(onSwipe)
    if (!enabled) return this
    return pointerInput(Unit) {
        val distance = 96.dp.toPx()
        awaitEachGesture {
            val down = awaitFirstDown()
            var claimed = false
            while (true) {
                val event = awaitPointerEvent()
                val point = event.changes.firstOrNull { it.id == down.id } ?: break
                if (event.changes.any { it.id != down.id && it.pressed } || point.isConsumed ||
                    !claimed && point.uptimeMillis - down.uptimeMillis >= viewConfiguration.longPressTimeoutMillis
                ) break
                val move = point.position - down.position
                if (!claimed && abs(move.y) > viewConfiguration.touchSlop &&
                    abs(move.y) >= abs(move.x)
                ) break
                if (!point.pressed) {
                    val direction = swipeDirection(move.x, move.y, distance)
                    if (claimed && direction != 0) {
                        point.consume()
                        action(direction)
                    }
                    break
                }
                if (claimed || abs(move.x) > viewConfiguration.touchSlop && abs(move.x) > abs(move.y) * 1.5f) {
                    point.consume()
                    claimed = true
                }
            }
        }
    }
}

@Composable
internal fun Modifier.reviewDrag(
    enabled: Boolean, threshold: Float, onDrag: (Float) -> Unit, onFinish: (Int) -> Unit,
): Modifier {
    val drag by rememberUpdatedState(onDrag)
    val finish by rememberUpdatedState(onFinish)
    val coordinates = remember { mutableStateOf<LayoutCoordinates?>(null) }
    if (!enabled) return this
    return onGloballyPositioned { coordinates.value = it }.pointerInput(threshold) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            val start = coordinates.value?.takeIf { it.isAttached }?.localToRoot(down.position) ?: down.position
            var claimed = false
            var direction = 0
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                val point = event.changes.firstOrNull { it.id == down.id } ?: break
                if (event.changes.any { it.id != down.id && it.pressed } || point.isConsumed) break
                val position = coordinates.value?.takeIf { it.isAttached }?.localToRoot(point.position) ?: point.position
                val delta = position - start
                val slop = viewConfiguration.touchSlop
                if (!claimed && abs(delta.y) > slop && abs(delta.y) >= abs(delta.x)) break
                if (!point.pressed) {
                    if (claimed) {
                        point.consume()
                        direction = swipeDirection(delta.x, delta.y, threshold)
                    }
                    break
                }
                if (claimed || abs(delta.x) > slop && abs(delta.x) > abs(delta.y) * 1.5f) {
                    claimed = true
                    point.consume()
                    drag(delta.x)
                }
            }
            if (claimed) finish(direction)
        }
    }
}

@Composable
internal fun CardImage.painter(): Painter {
    val context = LocalContext.current
    val packed = png
    if (packed == null) return painterResource(resource(context))
    val bitmap by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, packed) {
        value = withContext(Dispatchers.IO) { decodeStudyBitmap(packed)?.asImageBitmap() }
    }
    return bitmap?.let { remember(it) { BitmapPainter(it) } }
        ?: remember { androidx.compose.ui.graphics.painter.ColorPainter(Panel) }
}

internal fun decodeStudyBitmap(packed: String): android.graphics.Bitmap? = runCatching {
    val bytes = Base64.decode(packed, Base64.DEFAULT)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 3072) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
}.getOrNull()

internal fun Painter.aspect(): Float = (intrinsicSize.width / intrinsicSize.height).takeIf { it.isFinite() && it > 0 } ?: 1f

@Composable
internal fun ImagePreview(image: CardImage, modifier: Modifier = Modifier, onOpen: () -> Unit) {
    val painter = image.painter()
    Box(
        modifier.fillMaxWidth().aspectRatio(painter.aspect()).clip(RoundedCornerShape(10.dp))
            .clickable(role = Role.Button, onClickLabel = "Ampliar imagem", onClick = onOpen),
    ) {
        Image(painter, image.description, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
        Box(
            Modifier.align(Alignment.BottomEnd).padding(8.dp).size(37.dp)
                .clip(RoundedCornerShape(8.dp)).background(Graphite),
            contentAlignment = Alignment.Center,
        ) { LineIcon(Glyph.Expand, Ink, Modifier.size(18.dp)) }
    }
}

@Composable
internal fun ImageViewer(image: CardImage, onClose: () -> Unit) {
    val painter = image.painter()
    MediaDialog("Imagem ampliada", painter.aspect(), onClose) { modifier ->
        Image(painter, image.description, modifier, contentScale = ContentScale.Fit)
    }
}

@Composable
internal fun MediaDialog(
    title: String, ratio: Float, onClose: () -> Unit,
    controls: @Composable () -> Unit = {},
    content: @Composable (Modifier) -> Unit,
) {
    var zoom by remember { mutableFloatStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var area by remember { mutableStateOf(IntSize.Zero) }

    fun adjust(next: Float, movement: Offset = Offset.Zero) {
        zoom = next.coerceIn(1f, 4f)
        val width = minOf(area.width.toFloat(), area.height * ratio)
        val limitX = ((width * zoom - area.width) / 2).coerceAtLeast(0f)
        val limitY = ((width / ratio * zoom - area.height) / 2).coerceAtLeast(0f)
        pan = Offset((pan.x + movement.x).coerceIn(-limitX, limitX), (pan.y + movement.y).coerceIn(-limitY, limitY))
    }

    val transform = rememberTransformableState { change, movement, _ -> adjust(zoom * change, movement) }
    Dialog(onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(Modifier.fillMaxSize().background(Color(0xFF110F13)).safeDrawingPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Title(title, 24, Modifier.weight(1f))
                ActionIcon(Glyph.Close, "Fechar imagem", onClose)
            }
            BoxWithConstraints(
                Modifier.weight(1f).fillMaxWidth().padding(horizontal = 12.dp).clipToBounds()
                    .onSizeChanged { area = it; adjust(zoom) }
                    .transformable(transform, canPan = { zoom > 1f }),
                contentAlignment = Alignment.Center,
            ) {
                val width = minOf(maxWidth, maxHeight * ratio)
                Box(Modifier.width(width).aspectRatio(ratio).graphicsLayer {
                    scaleX = zoom
                    scaleY = zoom
                    translationX = pan.x
                    translationY = pan.y
                }) { content(Modifier.fillMaxSize()) }
            }
            controls()
            Row(Modifier.fillMaxWidth().padding(bottom = 9.dp), horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically) {
                ActionIcon(Glyph.Minus, "Diminuir zoom", { adjust(zoom - .5f) }, zoom > 1f)
                Text("${(zoom * 100).toInt()}%", color = Ink, style = MaterialTheme.typography.labelLarge)
                ActionIcon(Glyph.Plus, "Aumentar zoom", { adjust(zoom + .5f) }, zoom < 4f)
            }
        }
    }
}

@Composable
internal fun ActionIcon(glyph: Glyph, label: String, onClick: () -> Unit, enabled: Boolean = true) {
    IconButton(onClick = onClick, enabled = enabled,
        modifier = Modifier.semantics { contentDescription = label }) {
        LineIcon(glyph, if (enabled) Ink else Muted.copy(alpha = .45f), Modifier.size(21.dp))
    }
}
