package app.alita.voice

import android.media.AudioFormat
import android.media.AudioTrack
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val SPEAKS_AT = 24_000
/** Small steps, so that an interruption is heard at once. 40 ms of PCM16. */
private const val STEP = SPEAKS_AT * 2 / 25
private const val QUIET = 0.2f

/** Plays what arrives, in order, and can drop all of it at once. */
internal class Speaker(session: Int, private val onPlaying: (Boolean) -> Unit) {
  private val track =
    AudioTrack(
      SPEECH,
      AudioFormat.Builder()
        .setSampleRate(SPEAKS_AT)
        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
        .build(),
      maxOf(
        AudioTrack.getMinBufferSize(
          SPEAKS_AT,
          AudioFormat.CHANNEL_OUT_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
        ),
        STEP * 4,
      ),
      AudioTrack.MODE_STREAM,
      session,
    )
  private val waiting = LinkedBlockingQueue<ByteArray>()
  private val gate = Any()
  private var written = 0L

  @Volatile private var open = true

  @Volatile private var round = 0

  init {
    track.play()
    thread(name = "alita-speaker", priority = Thread.MAX_PRIORITY) {
      var playing = false
      while (open) {
        val now = round
        val sound = waiting.poll(if (playing) 40 else 500, TimeUnit.MILLISECONDS)
        if (sound != null && now == round) {
          if (!playing) onPlaying(true)
          playing = true
          var at = 0
          while (open && now == round && at < sound.size) {
            val size = minOf(STEP, sound.size - at)
            synchronized(gate) { if (now == round) written += put(sound, at, size) }
            at += size
          }
        } else if (playing && waiting.isEmpty() && drained()) {
          playing = false
          onPlaying(false)
        }
      }
      track.release()
      if (playing) onPlaying(false)
    }
  }

  private fun put(sound: ByteArray, at: Int, size: Int): Int =
    maxOf(0, track.write(sound, at, size)) / 2

  private fun drained() =
    synchronized(gate) { (track.playbackHeadPosition.toLong() and 0xffffffffL) >= written }

  fun play(sound: ByteArray) {
    waiting.put(sound)
  }

  fun flush() {
    round += 1
    waiting.clear()
    synchronized(gate) {
      track.pause()
      track.flush() // Also sets the playback position back to zero.
      written = 0
      track.play()
    }
  }

  fun duck(on: Boolean) {
    track.setVolume(if (on) QUIET else 1f)
  }

  fun close() {
    open = false
    round += 1
    waiting.clear()
    runCatching { track.pause() }
  }
}
