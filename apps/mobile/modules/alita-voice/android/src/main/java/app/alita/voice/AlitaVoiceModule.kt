package app.alita.voice

import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The same name as BACKGROUND in index.ts. */
private const val TASK = "AlitaTalking"

class AlitaVoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val listener =
    object : PresenceListener {
      override fun onPiece(sound: String, peak: Double) =
        sendEvent("onPiece", mapOf("sound" to sound, "peak" to peak))

      override fun onPlaying(playing: Boolean) =
        sendEvent("onPlaying", mapOf("playing" to playing))

      override fun onEnd() = sendEvent("onEnd")

      override fun onCalled() = sendEvent("onCalled")

      override fun keepRunning() {
        val react = appContext.reactContext as? ReactContext ?: return
        UiThreadUtil.runOnUiThread {
          HeadlessJsTaskContext.getInstance(react)
            .startTask(HeadlessJsTaskConfig(TASK, Arguments.createMap(), 0, true))
        }
      }
    }

  override fun definition() = ModuleDefinition {
    Name("AlitaVoice")
    Events("onPiece", "onPlaying", "onEnd", "onCalled")

    OnCreate { Presence.listener = listener }
    OnDestroy {
      if (Presence.listener === listener) Presence.listener = null
      UiThreadUtil.runOnUiThread { Presence.hangUp() }
    }

    AsyncFunction("start") {
      if (Presence.allowed(context)) {
        Presence.talk(context)
        true
      } else {
        false
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("wake") { on: Boolean ->
      val can = !on || Presence.allowed(context)
      if (can) Presence.wake(context, on)
      can
    }.runOnQueue(Queues.MAIN)

    Function("stop") { UiThreadUtil.runOnUiThread { Presence.hangUp() } }
    Function("mute") { on: Boolean ->
      UiThreadUtil.runOnUiThread { Presence.with { muted = on } }
    }
    Function("play") { sound: String -> UiThreadUtil.runOnUiThread { Presence.with { play(sound) } } }
    Function("flush") { UiThreadUtil.runOnUiThread { Presence.with { flush() } } }
    Function("duck") { on: Boolean -> UiThreadUtil.runOnUiThread { Presence.with { duck(on) } } }
    Function("yieldMicrophone") { on: Boolean ->
      UiThreadUtil.runOnUiThread { Presence.yieldMicrophone(on) }
    }

    AsyncFunction("openApp") { name: String -> openApp(context, name) }.runOnQueue(Queues.MAIN)
    AsyncFunction("setAlarm") { hour: Int, minute: Int, label: String ->
      setAlarm(context, hour, minute, label)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("setTimer") { seconds: Int, label: String -> setTimer(context, seconds, label) }
      .runOnQueue(Queues.MAIN)

    Function("isAssistant") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
        context.getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_ASSISTANT)
    }
    Function("openAssistantSettings") {
      context.startActivity(
        Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }
  }
}
