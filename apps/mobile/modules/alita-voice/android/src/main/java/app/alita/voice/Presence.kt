package app.alita.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat

/** What the app is told. */
internal interface PresenceListener {
  fun onPiece(sound: String, peak: Double)

  fun onPlaying(playing: Boolean)

  fun onEnd()

  fun onCalled()

  /** Keeps the app's timers running while someone talks out of sight. */
  fun keepRunning()
}

/** How long the app has to begin a conversation before the notification offers it. */
private const val ANSWER_WITHIN = 2500L

/**
 * Who has the microphone: a conversation, the wake word, or somebody else for a while. One place
 * decides, on the main thread, so two of them can never want it at once.
 */
@SuppressLint("StaticFieldLeak") // The application's context lives as long as this does.
internal object Presence {
  var listener: PresenceListener? = null
  private val main = Handler(Looper.getMainLooper())
  private var context: Context? = null
  private var conversation: Conversation? = null
  private var spotter: WakeWord? = null
  private var waking = false
  private var yielded = false

  val talking
    get() = conversation != null
  val waiting
    get() = waking && !yielded
  val needed
    get() = talking || waking

  fun allowed(context: Context) =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
      PackageManager.PERMISSION_GRANTED

  fun talk(from: Context) {
    if (talking) return
    context = from
    // The spotter lets go first: the conversation wants the same microphone.
    quiet()
    conversation =
      try {
        Conversation(
          from,
          { sound, peak -> listener?.onPiece(sound, peak) },
          { listener?.onPlaying(it) },
          { ended() },
        )
      } catch (error: RuntimeException) {
        settle()
        throw error
      }
    PresenceService.start(from)
    listener?.keepRunning()
  }

  fun hangUp() {
    conversation?.close()
    conversation = null
    settle()
  }

  fun wake(from: Context, on: Boolean) {
    context = from
    if (on == waking) return
    waking = on
    if (on && !talking) PresenceService.start(from)
    settle()
  }

  fun yieldMicrophone(on: Boolean) {
    yielded = on
    settle()
  }

  fun with(what: Conversation.() -> Unit) {
    conversation?.what()
  }

  /** End on the notification: the conversation first, the waiting with the second press. */
  fun ended() {
    if (talking) {
      listener?.onEnd()
      hangUp()
    } else {
      waking = false
      listener?.onEnd()
      settle()
    }
  }

  /** The service is gone, so the right to listen is too. */
  fun gone() {
    waking = false
    if (talking) listener?.onEnd()
    conversation?.close()
    conversation = null
    quiet()
  }

  private fun settle() {
    val from = context ?: return
    if (!needed) {
      quiet()
      PresenceService.stop(from)
      return
    }
    if (talking || yielded) {
      quiet()
    } else if (spotter == null) {
      spotter =
        try {
          WakeWord(from) { main.post { called(from) } }
        } catch (_: RuntimeException) {
          null // Another app has the microphone. The next change tries again.
        }
    }
    if (needed) PresenceService.refresh(from)
  }

  private fun called(from: Context) {
    if (talking || yielded || !waking) return
    listener?.onCalled()
    listener?.keepRunning()
    main.postDelayed({ if (!talking && !yielded && waking) PresenceService.sayCalled(from) }, ANSWER_WITHIN)
  }

  private fun quiet() {
    spotter?.close()
    spotter = null
  }
}
