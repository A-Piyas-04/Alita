package app.alita.voice

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/** What a long press on the power or home button opens, and the button on a headset. */
class AssistActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    startActivity(talkIntent(this))
    finish()
  }
}

/** Opens the chat and starts a conversation there. */
internal fun talkIntent(context: Context): Intent =
  Intent(Intent.ACTION_VIEW, Uri.parse("alita://chat?talk=1"))
    .setPackage(context.packageName)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
