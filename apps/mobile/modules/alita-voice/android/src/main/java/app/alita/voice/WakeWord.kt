package app.alita.voice

import android.content.Context
import android.media.MediaRecorder
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineStream
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig

private const val PIECE = HEARS_AT / 10
/** Silence needs no thinking, which is most of the day. Kept pieces give her the start of the word. */
private const val AUDIBLE = 0.012
private const val BEFORE = 4
private const val AFTER = 15

private fun spotter(context: Context) =
  KeywordSpotter(
    context.assets,
    KeywordSpotterConfig(
      featConfig = FeatureConfig(sampleRate = HEARS_AT, featureDim = 80),
      modelConfig =
        OnlineModelConfig(
          transducer =
            OnlineTransducerModelConfig(
              encoder = "wake/encoder.onnx",
              decoder = "wake/decoder.onnx",
              joiner = "wake/joiner.onnx",
            ),
          tokens = "wake/tokens.txt",
          numThreads = 1,
        ),
      maxActivePaths = 4,
      keywordsFile = "wake/keywords.txt",
      numTrailingBlanks = 1,
    ),
  )

/** Listens for her name on this phone. Nothing is kept, and nothing leaves it. */
internal class WakeWord(private val context: Context, onCalled: () -> Unit) {
  /** Loaded by the first sound, on the microphone's thread: it takes a moment. */
  private var ear: Pair<KeywordSpotter, OnlineStream>? = null
  private var open = true
  private val before = ArrayDeque<ShortArray>()
  private var after = 0
  private val microphone =
    Microphone(MediaRecorder.AudioSource.VOICE_RECOGNITION, PIECE) { piece ->
      for (sound in audible(piece)) if (hears(sound)) onCalled()
    }

  private fun audible(piece: ShortArray): List<ShortArray> {
    if (peakOf(piece) >= AUDIBLE) after = AFTER else if (after > 0) after -= 1
    if (after > 0) return (before + listOf(piece)).also { before.clear() }
    before.addLast(piece)
    if (before.size > BEFORE) before.removeFirst()
    return emptyList()
  }

  @Synchronized
  private fun hears(sound: ShortArray): Boolean {
    if (!open) return false
    val (spotter, stream) =
      ear ?: spotter(context).let { it to it.createStream() }.also { ear = it }
    stream.acceptWaveform(FloatArray(sound.size) { sound[it] / 32768f }, HEARS_AT)
    var heard = false
    while (spotter.isReady(stream)) {
      spotter.decode(stream)
      if (spotter.getResult(stream).keyword.isNotEmpty()) {
        spotter.reset(stream)
        heard = true
      }
    }
    return heard
  }

  fun close() {
    microphone.close()
    synchronized(this) {
      open = false
      ear?.let { (spotter, stream) ->
        stream.release()
        spotter.release()
      }
      ear = null
    }
  }
}
