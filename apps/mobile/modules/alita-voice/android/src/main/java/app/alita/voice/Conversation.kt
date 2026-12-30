package app.alita.voice

import android.content.Context
import android.media.MediaRecorder
import android.util.Base64
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

/** 40 ms: often enough to be quick, seldom enough for the bridge. */
private const val PIECE = HEARS_AT / 25

internal fun peakOf(sound: ShortArray): Double =
  sound.maxOf { abs(it.toInt()) } / 32768.0

private fun ShortArray.encoded(): String {
  val bytes = ByteBuffer.allocate(size * 2).order(ByteOrder.LITTLE_ENDIAN)
  bytes.asShortBuffer().put(this)
  return Base64.encodeToString(bytes.array(), Base64.NO_WRAP)
}

/** Hearing and speaking at the same time, without hearing itself. */
internal class Conversation(
  context: Context,
  onPiece: (String, Double) -> Unit,
  onPlaying: (Boolean) -> Unit,
  onLost: () -> Unit,
) {
  @Volatile var muted = false
  private val route = Route(context, onLost).apply { open() }
  private val microphone =
    try {
      Microphone(MediaRecorder.AudioSource.VOICE_COMMUNICATION, PIECE) {
        if (!muted) onPiece(it.encoded(), peakOf(it))
      }
    } catch (error: IllegalStateException) {
      route.close()
      throw error
    }
  private val effects = microphone.cancelEcho()
  private val speaker = Speaker(microphone.session, onPlaying)

  fun play(sound: String) = speaker.play(Base64.decode(sound, Base64.DEFAULT))

  fun flush() = speaker.flush()

  fun duck(on: Boolean) = speaker.duck(on)

  fun close() {
    microphone.close()
    speaker.close()
    effects.forEach { it.release() }
    route.close()
  }
}
