// Reminders (稍後回來, the evening summary) on Android. Copied into the generated project by
// scripts/android-reminders.mjs, which adds the package line; the page's side is
// src/lib/reminders.ts.
//
// The notification plugin's own scheduling is not used: in a release build R8 renames the
// fields it reads its daily schedule into, so that one never worked, and it does not keep
// what it scheduled, so a restart or an update of the app lost the rest. Here the list is kept
// (as plain JSON, nothing for R8 to break) and scheduled again whenever Android drops it.
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import java.util.Calendar
import org.json.JSONObject

object EyesReminders {
  private const val CHANNEL = "eyes_reminders"
  private const val DAILY_ID = 900001
  /** An evening summary missed by more than this (the phone was off) is left out. */
  private const val DAILY_LATE = 3 * 3600_000L
  /** Tests set the time. */
  internal var clock: () -> Long = System::currentTimeMillis

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("eyes_reminders", Context.MODE_PRIVATE)
  private fun data(ctx: Context) = try {
    JSONObject(prefs(ctx).getString("data", null) ?: "{}")
  } catch (e: Exception) {
    JSONObject()
  }
  private fun items(d: JSONObject): List<JSONObject> {
    val a = d.optJSONArray("items") ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
  }
  private fun key(i: JSONObject) = "${i.optInt("id")}:${i.optLong("at")}"
  private fun fired(ctx: Context): Set<String> = prefs(ctx).getStringSet("fired", emptySet())!!.toSet()

  /** Done in the widget with the app closed (`key`: of the reminders' items): no reminder, until the page's next list. */
  @Synchronized
  fun skip(ctx: Context, key: String, on: Boolean) {
    val now = skipped(ctx)
    prefs(ctx).edit().putStringSet("skip", if (on) now + key else now - key).commit()
  }
  private fun skipped(ctx: Context): Set<String> = prefs(ctx).getStringSet("skip", emptySet())!!.toSet()

  /** The page's list, in place of the one before. */
  @Synchronized
  fun set(ctx: Context, next: JSONObject) {
    val old = data(ctx)
    items(old).forEach { cancel(ctx, it.optInt("id")) }
    cancel(ctx, DAILY_ID)
    val known = items(old).map { key(it) }.toSet()
    val shown = fired(ctx)
    val now = clock()
    // Its time passed without the alarm: now. One the page only just added in the past: never.
    val list = items(next)
    val skip = skipped(ctx)
    list.filter { it.optLong("at") <= now && key(it) in known && key(it) !in shown && it.optString("key") !in skip }.forEach { show(ctx, next, it) }
    prefs(ctx).edit()
      .putString("data", next.toString())
      .putStringSet("fired", list.filter { it.optLong("at") <= now }.map { key(it) }.toSet())
      .putStringSet("skip", skip intersect list.map { it.optString("key") }.toSet())
      .remove("dailyAt")
      .commit()
    schedule(ctx, next, now)
  }

  /** Android forgot the alarms (a restart, an update of the app), or the clock changed. */
  @Synchronized
  fun restore(ctx: Context) {
    val d = data(ctx)
    val now = clock()
    val shown = fired(ctx)
    val late = items(d).filter { it.optLong("at") <= now && key(it) !in shown }
    val skip = skipped(ctx)
    late.filter { it.optString("key") !in skip }.forEach { show(ctx, d, it) }
    val daily = d.optJSONObject("daily")
    val dailyAt = prefs(ctx).getLong("dailyAt", 0)
    if (daily != null && dailyAt in (now - DAILY_LATE)..now) show(ctx, d, daily)
    prefs(ctx).edit().putStringSet("fired", shown + late.map { key(it) }).commit()
    schedule(ctx, d, now)
  }

  /** An alarm went off. */
  @Synchronized
  fun fire(ctx: Context, id: Int) {
    val d = data(ctx)
    val now = clock()
    if (id == DAILY_ID) {
      val daily = d.optJSONObject("daily") ?: return
      show(ctx, d, daily)
      scheduleDaily(ctx, daily, maxOf(now, prefs(ctx).getLong("dailyAt", 0)))
      return
    }
    val item = items(d).find { it.optInt("id") == id } ?: return
    val shown = fired(ctx)
    if (key(item) in shown) return
    if (item.optString("key") !in skipped(ctx)) show(ctx, d, item)
    prefs(ctx).edit().putStringSet("fired", shown + key(item)).commit()
  }

  /** What the settings show: when the next one comes, and what would keep it from coming. */
  fun status(ctx: Context): JSONObject {
    val d = data(ctx)
    val now = clock()
    val manager = ctx.getSystemService(NotificationManager::class.java)
    val times = items(d).map { it.optLong("at") } + (if (d.optJSONObject("daily") != null) listOf(prefs(ctx).getLong("dailyAt", 0)) else emptyList())
    val channelOff = Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
    val restricted = Build.VERSION.SDK_INT >= 28 && ctx.getSystemService(ActivityManager::class.java)?.isBackgroundRestricted == true
    return JSONObject()
      .put("next", times.filter { it > now }.minOrNull() ?: 0L)
      .put("allowed", manager.areNotificationsEnabled() && !channelOff)
      .put("exact", canBeExact(ctx.getSystemService(AlarmManager::class.java)))
      .put("restricted", restricted)
  }

  private fun schedule(ctx: Context, d: JSONObject, now: Long) {
    channel(ctx, d)
    items(d).filter { it.optLong("at") > now }.forEach { alarm(ctx, it.optInt("id"), it.optLong("at")) }
    d.optJSONObject("daily")?.let { scheduleDaily(ctx, it, now) }
  }

  private fun scheduleDaily(ctx: Context, daily: JSONObject, after: Long) {
    val c = Calendar.getInstance()
    c.timeInMillis = after
    c.set(Calendar.HOUR_OF_DAY, daily.optInt("hour"))
    c.set(Calendar.MINUTE, daily.optInt("minute"))
    c.set(Calendar.SECOND, 0)
    c.set(Calendar.MILLISECOND, 0)
    if (c.timeInMillis <= after) c.add(Calendar.DAY_OF_MONTH, 1)
    prefs(ctx).edit().putLong("dailyAt", c.timeInMillis).commit()
    alarm(ctx, DAILY_ID, c.timeInMillis)
  }

  private fun canBeExact(alarms: AlarmManager) = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()

  private fun alarm(ctx: Context, id: Int, at: Long) {
    val alarms = ctx.getSystemService(AlarmManager::class.java)
    val intent = pending(ctx, id)
    try {
      if (canBeExact(alarms)) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
        return
      }
    } catch (e: SecurityException) {
      // Not allowed after all: about then.
    }
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
  }

  private fun cancel(ctx: Context, id: Int) = ctx.getSystemService(AlarmManager::class.java).cancel(pending(ctx, id))

  private fun pending(ctx: Context, id: Int): PendingIntent =
    PendingIntent.getBroadcast(
      ctx,
      id,
      Intent(ctx, EyesRemindersReceiver::class.java).setAction(EyesRemindersReceiver.FIRE).putExtra("id", id),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  private fun channel(ctx: Context, d: JSONObject) {
    if (Build.VERSION.SDK_INT < 26) return
    val name = d.optString("channel").ifEmpty { "EYES" }
    ctx.getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_HIGH))
  }

  @Suppress("DEPRECATION")
  private fun show(ctx: Context, d: JSONObject, what: JSONObject) {
    channel(ctx, d)
    val icon = ctx.resources.getIdentifier("ic_notification", "drawable", ctx.packageName)
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else Notification.Builder(ctx).setDefaults(Notification.DEFAULT_ALL).setPriority(Notification.PRIORITY_HIGH)
    builder.setSmallIcon(if (icon != 0) icon else android.R.drawable.ic_popup_reminder)
      .setColor(Color.parseColor("#5BA83A"))
      .setContentTitle(what.optString("title"))
      .setContentText(what.optString("body"))
      .setStyle(Notification.BigTextStyle().bigText(what.optString("body")))
      .setCategory(Notification.CATEGORY_REMINDER)
      .setAutoCancel(true)
    ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    ctx.getSystemService(NotificationManager::class.java).notify("eyes-reminder", what.optInt("id", DAILY_ID), builder.build())
  }
}

class EyesRemindersReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == FIRE) EyesReminders.fire(context, intent.getIntExtra("id", 0)) else EyesReminders.restore(context)
  }

  companion object {
    const val FIRE = "app.eyes.REMIND"
  }
}
