package app.alita.voice

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.AlarmClock

/** Opens an installed app by the name under its icon. Returns that name, or null. */
internal fun openApp(context: Context, wanted: String): String? {
  val packages = context.packageManager
  val launchable =
    packages
      .queryIntentActivities(
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
        0,
      )
      .map { it.loadLabel(packages).toString() to it.activityInfo.packageName }
  val name = wanted.trim().lowercase()
  val (label, id) =
    launchable.find { it.first.lowercase() == name }
      ?: launchable.filter { it.first.lowercase().startsWith(name) }.minByOrNull { it.first.length }
      ?: launchable.filter { name in it.first.lowercase() }.minByOrNull { it.first.length }
      ?: return null
  val open = packages.getLaunchIntentForPackage(id) ?: return null
  context.startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  return label
}

internal fun setAlarm(context: Context, hour: Int, minute: Int, label: String) =
  clock(
    context,
    Intent(AlarmClock.ACTION_SET_ALARM)
      .putExtra(AlarmClock.EXTRA_HOUR, hour)
      .putExtra(AlarmClock.EXTRA_MINUTES, minute),
    label,
  )

internal fun setTimer(context: Context, seconds: Int, label: String) =
  clock(
    context,
    Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, seconds),
    label,
  )

/** False when no clock app takes it. */
private fun clock(context: Context, intent: Intent, label: String): Boolean =
  try {
    context.startActivity(
      intent
        .putExtra(AlarmClock.EXTRA_MESSAGE, label)
        .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
    true
  } catch (_: ActivityNotFoundException) {
    false
  }
