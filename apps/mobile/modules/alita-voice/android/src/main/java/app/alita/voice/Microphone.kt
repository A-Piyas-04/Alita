package app.alita.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import kotlin.concurrent.thread

internal const val HEARS_AT = 16_000

/** Reads the microphone on its own thread. The caller has checked the permission. */
@SuppressLint("MissingPermission")
internal class Microphone(source: Int, samples: Int, private val onPiece: (ShortArray) -> Unit) {
  private val record =
    AudioRecord(
      source,
      HEARS_AT,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      maxOf(
        AudioRecord.getMinBufferSize(
          HEARS_AT,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
        ),
        samples * 8,
      ),
    )
  val session = record.audioSessionId

  @Volatile private var open = true

  init {
    check(record.state == AudioRecord.STATE_INITIALIZED) { "The microphone did not open" }
    record.startRecording()
    thread(name = "alita-microphone", priority = Thread.MAX_PRIORITY) {
      val piece = ShortArray(samples)
      while (open) {
        val read = record.read(piece, 0, samples)
        if (read < 0) break
        if (open && read > 0) onPiece(piece.copyOf(read))
      }
      record.release()
    }
  }

  /** Phones differ in whether the conversation source does this by itself. */
  fun cancelEcho(): List<android.media.audiofx.AudioEffect> =
    listOfNotNull(
      if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(session) else null,
      if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(session) else null,
    ).onEach { it.enabled = true }

  fun close() {
    open = false
    runCatching { record.stop() }
  }
}
