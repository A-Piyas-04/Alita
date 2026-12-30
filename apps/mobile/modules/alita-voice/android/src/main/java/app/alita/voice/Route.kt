package app.alita.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper

internal val SPEECH: AudioAttributes =
  AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

/** Puts the phone into conversation mode: a headset when there is one, the loudspeaker otherwise. */
internal class Route(context: Context, private val onLost: () -> Unit) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val main = Handler(Looper.getMainLooper())
  private val changes =
    object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(added: Array<AudioDeviceInfo>) = choose()

      override fun onAudioDevicesRemoved(removed: Array<AudioDeviceInfo>) = choose()
    }
  private val focus =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(SPEECH)
        .setOnAudioFocusChangeListener({ heard(it) }, main)
        .build()
    } else {
      null
    }

  private fun heard(change: Int) {
    // A phone call or another conversation. Notification sounds only ask to duck.
    val gone =
      change == AudioManager.AUDIOFOCUS_LOSS ||
        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT && audio.mode == AudioManager.MODE_IN_CALL
    if (gone) onLost()
  }

  fun open() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) audio.requestAudioFocus(focus!!)
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    audio.registerAudioDeviceCallback(changes, main)
    choose()
  }

  private fun choose() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val there = audio.availableCommunicationDevices
      BEST.firstNotNullOfOrNull { type -> there.find { it.type == type } }
        ?.let { audio.setCommunicationDevice(it) }
    } else {
      val headset =
        audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
          it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
            it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
        }
      @Suppress("DEPRECATION")
      audio.isSpeakerphoneOn = !headset
    }
  }

  fun close() {
    audio.unregisterAudioDeviceCallback(changes)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice()
    audio.mode = AudioManager.MODE_NORMAL
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) audio.abandonAudioFocusRequest(focus!!)
  }

  private companion object {
    val BEST =
      listOf(
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
      )
  }
}
