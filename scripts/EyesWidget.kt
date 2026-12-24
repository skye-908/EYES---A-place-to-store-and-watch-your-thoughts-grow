// The 任務 widget on Android's home screen. Copied into the generated project by
// scripts/android-widget.mjs, which adds the package line; the page's side is src/lib/widget.ts.
//
// The page hands over its tasks each time they change. What is ticked here is shown at
// once and kept until the page has taken it (the app is usually closed then), so a tick is
// never lost. Which daily tasks are today's is worked out here: a new day needs no page.
import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import java.lang.ref.WeakReference
import java.util.Calendar
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

object EyesWidget {
  /** Tests set the time. */
  internal var clock: () -> Long = System::currentTimeMillis
  /** The page, while the app is open: told when something is ticked here. */
  @Volatile var page: WeakReference<() -> Unit>? = null

  class Row(val head: String?, val task: JSONObject?, val done: Boolean)

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("eyes_widget", Context.MODE_PRIVATE)
  private fun data(ctx: Context): JSONObject? = prefs(ctx).getString("data", null)?.let {
    try {
      JSONObject(it)
    } catch (e: Exception) {
      null
    }
  }

  /** What was ticked here and the page has not taken yet, oldest first. */
  @Synchronized
  fun ticks(ctx: Context): JSONArray = try {
    JSONArray(prefs(ctx).getString("ticks", null) ?: "[]")
  } catch (e: Exception) {
    JSONArray()
  }
  private fun each(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }

  /** The page's tasks, in place of those before; it has taken the ticks up to `took`. */
  @Synchronized
  fun set(ctx: Context, next: JSONObject) {
    val took = next.optLong("took")
    val left = JSONArray(each(ticks(ctx)).filter { it.optLong("seq") > took })
    prefs(ctx).edit().putString("data", next.toString()).putString("ticks", left.toString()).commit()
    update(ctx)
  }

  /** A task was tapped. */
  @Synchronized
  fun tick(ctx: Context, id: String, daily: Boolean, day: String, on: Boolean) {
    val same = { t: JSONObject -> t.optString("id") == id && (!daily || t.optString("day") == day) }
    val seq = prefs(ctx).getLong("seq", 0) + 1
    val next = JSONArray(each(ticks(ctx)).filterNot(same))
    next.put(JSONObject().put("id", id).put("daily", daily).put("day", day).put("on", on).put("at", clock()).put("seq", seq))
    prefs(ctx).edit().putString("ticks", next.toString()).putLong("seq", seq).commit()
    EyesReminders.skip(ctx, if (daily) "$id:$day" else id, on)
    update(ctx)
    page?.get()?.invoke()
  }

  fun today(): String = Calendar.getInstance().let {
    it.timeInMillis = clock()
    String.format(Locale.ROOT, "%04d-%02d-%02d", it.get(Calendar.YEAR), it.get(Calendar.MONTH) + 1, it.get(Calendar.DAY_OF_MONTH))
  }

  /** What the widget lists now. */
  @Synchronized
  fun rows(ctx: Context): List<Row> {
    val d = data(ctx) ?: return emptyList()
    val day = today()
    val weekday = Calendar.getInstance().apply { timeInMillis = clock() }.get(Calendar.DAY_OF_WEEK) - 1
    val ticks = each(ticks(ctx))
    val daily = mutableListOf<Row>()
    val todo = mutableListOf<Row>()
    for (t in each(d.optJSONArray("tasks"))) {
      val id = t.optString("id")
      val days = t.optString("days")
      if (days.isNotEmpty()) {
        val did = t.optJSONArray("did")
        val done = ticks.lastOrNull { it.optString("id") == id && it.optString("day") == day }?.optBoolean("on")
          ?: (did != null && (0 until did.length()).any { did.optString(it) == day })
        if (done || days.contains(weekday.toString())) daily.add(Row(null, t, done))
      } else {
        val tick = ticks.lastOrNull { it.optString("id") == id }
        val done = tick?.optBoolean("on") ?: t.optBoolean("done")
        if (!done || (tick?.optString("day") ?: t.optString("doneDay")) == day) todo.add(Row(null, t, done))
      }
    }
    val head = { name: String, list: List<Row> -> Row("${d.optString(name)}  ${list.count { it.done }}/${list.size}", null, false) }
    return (if (daily.isEmpty()) daily else listOf(head("dailyName", daily)) + daily) + (if (todo.isEmpty()) todo else listOf(head("todoName", todo)) + todo)
  }

  internal fun color(ctx: Context, name: String, other: String): Int = parse(data(ctx)?.optJSONObject("colors")?.optString(name), Color.parseColor(other))
  internal fun parse(value: String?, other: Int): Int = try {
    if (value.isNullOrEmpty()) other else Color.parseColor(value)
  } catch (e: IllegalArgumentException) {
    other
  }
  fun textColor(ctx: Context) = color(ctx, "text", "#68B327")
  fun softColor(ctx: Context) = color(ctx, "soft", "#7E9382")
  fun accentColor(ctx: Context) = color(ctx, "accent", "#54A724")

  private fun widgets(ctx: Context, manager: AppWidgetManager) = manager.getAppWidgetIds(ComponentName(ctx, EyesWidgetProvider::class.java))

  @Suppress("DEPRECATION")
  fun update(ctx: Context) {
    val manager = AppWidgetManager.getInstance(ctx) ?: return
    val ids = widgets(ctx, manager)
    if (ids.isEmpty()) return
    manager.updateAppWidget(ids, views(ctx))
    manager.notifyAppWidgetViewDataChanged(ids, R.id.eyes_widget_list)
    // Again when the day changes (no need to wake the phone for it).
    val midnight = Calendar.getInstance().apply {
      timeInMillis = clock()
      add(Calendar.DAY_OF_MONTH, 1)
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 1)
    }
    val newDay = PendingIntent.getBroadcast(ctx, 1, Intent(ctx, EyesWidgetProvider::class.java).setAction(EyesWidgetProvider.DAY), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    ctx.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, midnight.timeInMillis, newDay)
  }

  @Suppress("DEPRECATION")
  fun views(ctx: Context): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.eyes_widget)
    val d = data(ctx)
    v.setInt(R.id.eyes_widget_back, "setColorFilter", color(ctx, "bg", "#1C2F15"))
    v.setTextViewText(R.id.eyes_widget_title, d?.optString("title")?.ifEmpty { null } ?: ctx.getString(R.string.eyes_widget_name))
    v.setTextColor(R.id.eyes_widget_title, textColor(ctx))
    v.setInt(R.id.eyes_widget_new, "setColorFilter", textColor(ctx))
    v.setContentDescription(R.id.eyes_widget_new, d?.optString("newName") ?: "+")
    v.setTextViewText(R.id.eyes_widget_empty, d?.optString("empty") ?: ctx.getString(R.string.eyes_widget_start))
    v.setTextColor(R.id.eyes_widget_empty, softColor(ctx))
    v.setOnClickPendingIntent(R.id.eyes_widget_title, open(ctx, "tasks", 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_empty, open(ctx, "tasks", 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_new, open(ctx, "new", 3))
    v.setRemoteAdapter(R.id.eyes_widget_list, Intent(ctx, EyesWidgetService::class.java))
    v.setEmptyView(R.id.eyes_widget_list, R.id.eyes_widget_empty)
    // Each row adds which task it is: that needs a changeable intent (only ever to this app's own receiver).
    val change = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    v.setPendingIntentTemplate(
      R.id.eyes_widget_list,
      PendingIntent.getBroadcast(ctx, 4, Intent(ctx, EyesWidgetProvider::class.java).setAction(EyesWidgetProvider.TICK), change or PendingIntent.FLAG_UPDATE_CURRENT),
    )
    return v
  }

  fun view(ctx: Context, row: Row): RemoteViews {
    if (row.task == null) {
      return RemoteViews(ctx.packageName, R.layout.eyes_widget_head).apply {
        setTextViewText(R.id.eyes_widget_head, row.head)
        setTextColor(R.id.eyes_widget_head, softColor(ctx))
      }
    }
    val t = row.task
    val note = t.optString("note")
    return RemoteViews(ctx.packageName, R.layout.eyes_widget_task).apply {
      setImageViewResource(R.id.eyes_widget_box, if (row.done) R.drawable.eyes_widget_on else R.drawable.eyes_widget_off)
      setInt(R.id.eyes_widget_box, "setColorFilter", parse(t.optString("color"), accentColor(ctx)))
      setTextViewText(R.id.eyes_widget_name, t.optString("name"))
      setTextColor(R.id.eyes_widget_name, if (row.done) softColor(ctx) else textColor(ctx))
      setTextViewText(R.id.eyes_widget_note, note)
      setTextColor(R.id.eyes_widget_note, softColor(ctx))
      setViewVisibility(R.id.eyes_widget_note, if (note.isEmpty()) View.GONE else View.VISIBLE)
      setOnClickFillInIntent(
        R.id.eyes_widget_row,
        Intent().putExtra("id", t.optString("id")).putExtra("daily", t.optString("days").isNotEmpty()).putExtra("day", today()).putExtra("on", !row.done),
      )
    }
  }

  private fun open(ctx: Context, what: String, code: Int): PendingIntent =
    PendingIntent.getActivity(
      ctx,
      code,
      Intent(ctx, MainActivity::class.java).setAction("app.eyes.OPEN_$what").putExtra("eyesOpen", what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  /** Ask the phone to put one on its home screen. */
  fun pin(ctx: Context) {
    if (canPin(ctx)) AppWidgetManager.getInstance(ctx).requestPinAppWidget(ComponentName(ctx, EyesWidgetProvider::class.java), null, null)
  }
  private fun canPin(ctx: Context) = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(ctx)?.isRequestPinAppWidgetSupported == true
  fun status(ctx: Context): JSONObject =
    JSONObject().put("canPin", canPin(ctx)).put("placed", AppWidgetManager.getInstance(ctx)?.let { widgets(ctx, it).size } ?: 0)
}

class EyesWidgetProvider : AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      TICK -> {
        val id = intent.getStringExtra("id") ?: return
        EyesWidget.tick(context, id, intent.getBooleanExtra("daily", false), intent.getStringExtra("day") ?: return, intent.getBooleanExtra("on", true))
      }
      DAY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> EyesWidget.update(context)
      else -> super.onReceive(context, intent)
    }
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = EyesWidget.update(context)

  companion object {
    const val TICK = "app.eyes.WIDGET_TICK"
    const val DAY = "app.eyes.WIDGET_DAY"
  }
}

class EyesWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = EyesWidgetRows(applicationContext)
}

class EyesWidgetRows(private val ctx: Context) : RemoteViewsService.RemoteViewsFactory {
  private var rows: List<EyesWidget.Row> = emptyList()

  override fun onCreate() {}
  override fun onDataSetChanged() {
    rows = EyesWidget.rows(ctx)
  }
  override fun onDestroy() {}
  override fun getCount() = rows.size
  // The launcher can ask for a row that has just gone.
  override fun getViewAt(position: Int): RemoteViews? = rows.getOrNull(position)?.let { EyesWidget.view(ctx, it) }
  override fun getLoadingView(): RemoteViews? = null
  override fun getViewTypeCount() = 2
  override fun getItemId(position: Int) = rows.getOrNull(position)?.let { (it.task?.optString("id") ?: "head${it.head?.substringBefore("  ")}").hashCode().toLong() } ?: position.toLong()
  override fun hasStableIds() = true
}
