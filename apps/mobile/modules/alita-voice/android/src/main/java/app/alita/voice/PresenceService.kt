package app.alita.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

private const val CHANNEL = "alita-listening"
private const val CALLED_CHANNEL = "alita-called"
private const val ONGOING = 4201
private const val CALLED = 4202
private const val END = "app.alita.voice.END"

/**
 * Android lets an app use the microphone out of sight only through a service that says so in a
 * notification. This is that service, and nothing else: [Presence] decides.
 */
class PresenceService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    ServiceCompat.startForeground(
      this,
      ONGOING,
      ongoing(this),
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      } else {
        0
      },
    )
    up = true
    if (intent?.action == END) Presence.ended()
    if (!Presence.needed) stop(this)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    up = false
    if (!stopping) Presence.gone()
    stopping = false
    // Someone may have begun again before the old one was gone.
    if (Presence.needed) start(applicationContext)
    super.onDestroy()
  }

  companion object {
    private var up = false
    private var stopping = false

    fun start(context: Context) =
      ContextCompat.startForegroundService(context, Intent(context, PresenceService::class.java))

    /** One that is still starting stops by itself. Android punishes stopping it earlier. */
    fun stop(context: Context) {
      if (!up || stopping) return
      stopping = true
      context.stopService(Intent(context, PresenceService::class.java))
    }

    /** Shows what is true now, without starting anything. */
    fun refresh(context: Context) {
      if (up && !stopping) manager(context).notify(ONGOING, ongoing(context))
    }

    /** Android doesn't let her come to the front by herself. One tap does. */
    fun sayCalled(context: Context) =
      manager(context).notify(
        CALLED,
        base(context, CALLED_CHANNEL)
          .setContentTitle("You called me")
          .setContentText("Tap to talk.")
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setTimeoutAfter(20_000)
          .setAutoCancel(true)
          .build(),
      )

    private fun manager(context: Context): NotificationManager {
      val manager = context.getSystemService(NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannels(
          listOf(
            NotificationChannel(CHANNEL, "While I listen", NotificationManager.IMPORTANCE_LOW),
            NotificationChannel(
              CALLED_CHANNEL,
              "When you call me",
              NotificationManager.IMPORTANCE_HIGH,
            ),
          ),
        )
      }
      return manager
    }

    private fun base(context: Context, channel: String): NotificationCompat.Builder {
      val icon =
        context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
      return NotificationCompat.Builder(context, channel)
        .setSmallIcon(if (icon != 0) icon else context.applicationInfo.icon)
        .setContentIntent(
          PendingIntent.getActivity(
            context,
            0,
            talkIntent(context),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
          ),
        )
    }

    private fun ongoing(context: Context): Notification {
      manager(context)
      val (title, text) =
        when {
          Presence.talking -> "Talking with ALITA" to "The microphone is on."
          Presence.waiting ->
            "Waiting for “Hey ALITA”" to "Only this phone listens. Nothing is kept."
          else -> "Not listening right now" to "Something else is using the microphone."
        }
      val end =
        PendingIntent.getService(
          context,
          1,
          Intent(context, PresenceService::class.java).setAction(END),
          PendingIntent.FLAG_IMMUTABLE,
        )
      return base(context, CHANNEL)
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .addAction(0, if (Presence.talking) "End" else "Stop listening", end)
        .build()
    }
  }
}
