// The 任務 and 編輯紀錄 widgets on Android's home screen. Copied into the generated project by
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
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.Rect
import android.graphics.RectF
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Base64
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import java.io.File
import java.lang.ref.WeakReference
import java.util.Calendar
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

object EyesWidget {
  /** Less wide than this (dp): the words before the icons. */
  private const val NARROW = 220
  /** Tests set the time. */
  internal var clock: () -> Long = System::currentTimeMillis
  /** The page, while the app is open: told when something is ticked here. */
  @Volatile var page: WeakReference<() -> Unit>? = null

  class Row(val task: JSONObject, val done: Boolean)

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
    (next.remove("art") as? JSONObject)?.let { EyesArt.set(ctx, it) }
    val left = JSONArray(each(ticks(ctx)).filter { it.optLong("seq") > took })
    prefs(ctx).edit().putString("data", next.toString()).putString("ticks", left.toString()).commit()
    EyesPet.ticked(ctx, left)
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
    EyesPet.ticked(ctx, next)
    EyesReminders.skip(ctx, if (daily) "$id:$day" else id, on)
    update(ctx)
    if (on) EyesPet.cheer(ctx)
    page?.get()?.invoke()
  }

  fun today(): String = Calendar.getInstance().let {
    it.timeInMillis = clock()
    String.format(Locale.ROOT, "%04d-%02d-%02d", it.get(Calendar.YEAR), it.get(Calendar.MONTH) + 1, it.get(Calendar.DAY_OF_MONTH))
  }

  /** The tab a widget shows: 每日任務, unless 待辦事項 was chosen today. */
  fun todoTab(ctx: Context, id: Int): Boolean = prefs(ctx).getString("tab$id", null) == today()
  fun choose(ctx: Context, id: Int, todo: Boolean) {
    prefs(ctx).edit().putString("tab$id", if (todo) today() else null).commit()
    update(ctx)
  }

  /** Today's: the daily tasks, and the to-dos. */
  @Synchronized
  fun rows(ctx: Context): Pair<List<Row>, List<Row>> {
    val d = data(ctx) ?: return emptyList<Row>() to emptyList()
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
        if (done || days.contains(weekday.toString())) daily.add(Row(t, done))
      } else {
        val tick = ticks.lastOrNull { it.optString("id") == id }
        val done = tick?.optBoolean("on") ?: t.optBoolean("done")
        if (!done || (tick?.optString("day") ?: t.optString("doneDay")) == day) todo.add(Row(t, done))
      }
    }
    return daily to todo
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
  private fun calendars(ctx: Context, manager: AppWidgetManager) = manager.getAppWidgetIds(ComponentName(ctx, EyesActivityWidgetProvider::class.java))

  @Suppress("DEPRECATION")
  fun update(ctx: Context) {
    val manager = AppWidgetManager.getInstance(ctx) ?: return
    val ids = widgets(ctx, manager)
    val calendars = calendars(ctx, manager)
    if (ids.isEmpty() && calendars.isEmpty()) return
    ids.forEach { manager.updateAppWidget(it, views(ctx, it)) }
    if (ids.isNotEmpty()) manager.notifyAppWidgetViewDataChanged(ids, R.id.eyes_widget_list)
    calendars.forEach { manager.updateAppWidget(it, calendar(ctx, it)) }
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

  /** How wide a widget is now, in dp. */
  fun width(ctx: Context, id: Int): Int {
    val o = AppWidgetManager.getInstance(ctx)?.getAppWidgetOptions(id)
    val key = if (ctx.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH
    return (o?.getInt(key) ?: 0).let { if (it > 0) it.coerceIn(130, 700) else 300 }
  }

  /** …and how high. */
  private fun height(ctx: Context, id: Int): Int {
    val o = AppWidgetManager.getInstance(ctx)?.getAppWidgetOptions(id)
    val key = if (ctx.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT
    return (o?.getInt(key) ?: 0).let { if (it > 0) it.coerceIn(110, 700) else 220 }
  }

  /** 編輯紀錄: how much was edited each day of this month, 0 (nothing) to 4; days to come -1. */
  fun levels(ctx: Context): List<Int> {
    val counts = data(ctx)?.optJSONObject("activity")?.optJSONObject("counts")
    val now = Calendar.getInstance().apply { timeInMillis = clock() }
    val month = today().substring(0, 8)
    val all = (1..now.getActualMaximum(Calendar.DAY_OF_MONTH)).map { counts?.optInt(month + String.format(Locale.ROOT, "%02d", it)) ?: 0 }
    val most = maxOf(1, all.max())
    return all.mapIndexed { i, n -> if (i >= now.get(Calendar.DAY_OF_MONTH)) -1 else if (n <= 0) 0 else minOf(4, (n * 4 + most - 1) / most) }
  }

  /** The 編輯紀錄 widget: this month; a tap anywhere opens the page. */
  fun calendar(ctx: Context, id: Int): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.eyes_widget_activity)
    val a = data(ctx)?.optJSONObject("activity")
    val wide = width(ctx, id)
    val accent = accentColor(ctx)
    val bg = color(ctx, "bg", "#1C2F15")
    v.setInt(R.id.eyes_widget_back, "setColorFilter", bg)
    v.setInt(R.id.eyes_widget_edge, "setColorFilter", accent)
    v.setInt(R.id.eyes_widget_eye, "setColorFilter", accent)
    v.setViewVisibility(R.id.eyes_widget_eye, if (wide < NARROW) View.GONE else View.VISIBLE)
    val now = Calendar.getInstance().apply { timeInMillis = clock() }
    val title = a?.optString("title")?.ifEmpty { null } ?: ctx.getString(R.string.eyes_widget_activity)
    val month = a?.optJSONObject("months")?.optString(today().substring(0, 7))?.ifEmpty { null } ?: "${now.get(Calendar.YEAR)}/${now.get(Calendar.MONTH) + 1}"
    val count = a?.optString("today")?.ifEmpty { null }?.replace("{0}", "${a.optJSONObject("counts")?.optInt(today()) ?: 0}")
    val room = wide - 28 - (if (wide < NARROW) 0 else 46)
    v.setImageViewBitmap(R.id.eyes_widget_name, EyesArt.text(ctx, title, 17f, textColor(ctx), room, bold = true))
    // Too narrow for both: today's.
    val sub = if (count == null) month else if (wide < NARROW) count else "$month · $count"
    v.setImageViewBitmap(R.id.eyes_widget_date, EyesArt.text(ctx, sub, 12.5f, softColor(ctx), room))
    val lead = (Calendar.getInstance().apply { timeInMillis = clock(); set(Calendar.DAY_OF_MONTH, 1) }.get(Calendar.DAY_OF_WEEK) + 5) % 7 // weeks start on Monday
    val week = a?.optJSONArray("week")
    v.setImageViewBitmap(
      R.id.eyes_widget_month,
      EyesArt.month(ctx, levels(ctx), lead, now.get(Calendar.DAY_OF_MONTH), (0 until 7).map { week?.optString(it) ?: "" }, wide - 28, height(ctx, id) - 74, accent, color(ctx, "panel", "#374914"), textColor(ctx), softColor(ctx)),
    )
    v.setContentDescription(R.id.eyes_widget_open, "$title $sub")
    v.setOnClickPendingIntent(R.id.eyes_widget_open, open(ctx, "activity", 5))
    return v
  }

  @Suppress("DEPRECATION")
  fun views(ctx: Context, id: Int): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.eyes_widget)
    val d = data(ctx)
    val wide = width(ctx, id)
    val (daily, todo) = rows(ctx)
    val todoTab = todoTab(ctx, id)
    // The count, the bar and "all done" are the shown tab's own.
    val rows = if (todoTab) todo else daily
    val kind = if (todoTab) "todo" else "tasks"
    val done = rows.count { it.done }
    val accent = accentColor(ctx)
    val bg = color(ctx, "bg", "#1C2F15")
    v.setInt(R.id.eyes_widget_back, "setColorFilter", bg)
    v.setInt(R.id.eyes_widget_edge, "setColorFilter", accent)
    v.setInt(R.id.eyes_widget_mark, "setColorFilter", accent)
    v.setInt(R.id.eyes_widget_mark, "setImageAlpha", 26)
    v.setViewVisibility(R.id.eyes_widget_mark, if (rows.isEmpty()) View.VISIBLE else View.GONE)
    v.setViewVisibility(R.id.eyes_widget_eye, if (wide < NARROW) View.GONE else View.VISIBLE)
    v.setInt(R.id.eyes_widget_eye, "setColorFilter", accent)
    v.setInt(R.id.eyes_widget_new_back, "setColorFilter", accent)
    v.setInt(R.id.eyes_widget_new_plus, "setColorFilter", bg)

    val title = d?.optString("title")?.ifEmpty { null } ?: ctx.getString(R.string.eyes_widget_name)
    val count = if (rows.isEmpty()) "" else "$done/${rows.size}"
    // Beside the title: the eye, the count and ＋. Too narrow for the count: without it.
    val room = wide - 12 - 12 - (if (wide < NARROW) 0 else 36) - 14 - 48
    val counted = count.isNotEmpty() && room > 110
    v.setImageViewBitmap(R.id.eyes_widget_name, EyesArt.text(ctx, title, 18f, textColor(ctx), room - (if (counted) 50 else 0), bold = true))
    val now = Calendar.getInstance().apply { timeInMillis = clock() }
    val day = d?.optJSONArray("days")?.optString(now.get(Calendar.DAY_OF_WEEK) - 1) ?: ""
    val date = if (rows.isNotEmpty() && done == rows.size) d?.optString("allDone") ?: "" else "${now.get(Calendar.MONTH) + 1}/${now.get(Calendar.DAY_OF_MONTH)} $day"
    v.setImageViewBitmap(R.id.eyes_widget_date, EyesArt.text(ctx, date.trim(), 12.5f, softColor(ctx), room - (if (counted) 50 else 0)))
    v.setViewVisibility(R.id.eyes_widget_count, if (counted) View.VISIBLE else View.GONE)
    if (counted) v.setImageViewBitmap(R.id.eyes_widget_count, EyesArt.text(ctx, count, 18f, accent, 60, bold = true))
    v.setContentDescription(R.id.eyes_widget_title, "$title $date $count".trim())
    v.setContentDescription(R.id.eyes_widget_new, d?.optString("newName") ?: "+")
    // An empty tab beside one with tasks keeps the bar's place: the tabs stay where they are.
    v.setViewVisibility(R.id.eyes_widget_bar, if (rows.isNotEmpty()) View.VISIBLE else if (daily.isEmpty() && todo.isEmpty()) View.GONE else View.INVISIBLE)
    if (rows.isNotEmpty()) v.setImageViewBitmap(R.id.eyes_widget_bar, EyesArt.bar(ctx, done, rows.size, wide - 28, accent, color(ctx, "panel", "#374914")))
    val say = d?.optString("empty") ?: ctx.getString(R.string.eyes_widget_start)
    v.setImageViewBitmap(R.id.eyes_widget_say, EyesArt.text(ctx, say, 14.5f, softColor(ctx), wide - 36, 3))
    v.setContentDescription(R.id.eyes_widget_empty, say)

    v.setViewVisibility(R.id.eyes_widget_tabs, if (d == null) View.GONE else View.VISIBLE)
    val tab = { on: Boolean, isTodo: Boolean, list: List<Row>, name: String, icon: String, whole: Int, iconId: Int, nameId: Int, line: Int, solid: Int ->
      val label = d?.optString(name) ?: ""
      val part = "${list.count { it.done }}/${list.size}"
      val picture = if (wide < NARROW) null else EyesArt.icon(ctx, icon)
      v.setViewVisibility(iconId, if (picture == null) View.GONE else View.VISIBLE)
      if (picture != null) v.setImageViewBitmap(iconId, picture)
      v.setInt(iconId, "setImageAlpha", if (on) 255 else 130)
      v.setImageViewBitmap(nameId, EyesArt.text(ctx, if (wide < NARROW || list.isEmpty()) label else "$label $part", 13f, if (on) accent else softColor(ctx), (wide - 28) / 2 - (if (picture == null) 4 else 26), bold = on))
      v.setInt(line, "setColorFilter", softColor(ctx))
      v.setViewVisibility(line, if (on) View.GONE else View.VISIBLE)
      v.setInt(solid, "setBackgroundColor", if (on) accent else Color.TRANSPARENT)
      v.setContentDescription(whole, "${if (on) "✓ " else ""}$label $part")
      val choose = Intent(ctx, EyesWidgetProvider::class.java).setAction(EyesWidgetProvider.TAB).setData(Uri.parse("eyes-widget-tab:$id/$isTodo")).putExtra("widget", id).putExtra("todo", isTodo)
      v.setOnClickPendingIntent(whole, PendingIntent.getBroadcast(ctx, 6, choose, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    tab(!todoTab, false, daily, "dailyName", "🔁", R.id.eyes_widget_daily, R.id.eyes_widget_daily_icon, R.id.eyes_widget_daily_name, R.id.eyes_widget_daily_line, R.id.eyes_widget_daily_on)
    tab(todoTab, true, todo, "todoName", "📝", R.id.eyes_widget_todo, R.id.eyes_widget_todo_icon, R.id.eyes_widget_todo_name, R.id.eyes_widget_todo_line, R.id.eyes_widget_todo_on)

    v.setOnClickPendingIntent(R.id.eyes_widget_title, open(ctx, kind, 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_empty, open(ctx, kind, 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_new, open(ctx, if (todoTab) "newtodo" else "new", 3))
    // Each widget its own list: they can differ in width.
    v.setRemoteAdapter(R.id.eyes_widget_list, Intent(ctx, EyesWidgetService::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).setData(Uri.parse("eyes-widget:$id")))
    v.setEmptyView(R.id.eyes_widget_list, R.id.eyes_widget_empty)
    // Each row adds which task it is, or that it opens the page (the receiver does both, as a list has one intent):
    // that needs a changeable intent (only ever to this app's own receiver).
    val change = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    v.setPendingIntentTemplate(
      R.id.eyes_widget_list,
      PendingIntent.getBroadcast(ctx, 4, Intent(ctx, EyesWidgetProvider::class.java).setAction(EyesWidgetProvider.TICK), change or PendingIntent.FLAG_UPDATE_CURRENT),
    )
    return v
  }

  fun view(ctx: Context, row: Row, wide: Int): RemoteViews {
    val t = row.task
    val name = t.optString("name")
    val note = t.optString("note")
    // Beside the text: the widget's and the card's edges, the icon and the box.
    val room = wide - 12 - 12 - 10 - (if (wide < NARROW) 0 else 24) - 9 - 48
    return RemoteViews(ctx.packageName, R.layout.eyes_widget_task).apply {
      setInt(R.id.eyes_widget_card, "setColorFilter", color(ctx, "panel", "#374914"))
      setInt(R.id.eyes_widget_card, "setImageAlpha", if (row.done) 120 else 255)
      icon(ctx, this, t.optString("icon"))
      if (wide < NARROW) setViewVisibility(R.id.eyes_widget_icon, View.GONE)
      setInt(R.id.eyes_widget_icon, "setImageAlpha", if (row.done) 110 else 255)
      setImageViewResource(R.id.eyes_widget_box, if (row.done) R.drawable.eyes_widget_on else R.drawable.eyes_widget_off)
      val own = parse(t.optString("color"), accentColor(ctx))
      setInt(R.id.eyes_widget_box, "setColorFilter", if (row.done || t.optString("color").isNotEmpty()) own else softColor(ctx))
      setImageViewBitmap(R.id.eyes_widget_name, EyesArt.text(ctx, name, 14f, if (row.done) softColor(ctx) else textColor(ctx), room, 2, strike = row.done))
      setViewVisibility(R.id.eyes_widget_note, if (note.isEmpty()) View.GONE else View.VISIBLE)
      if (note.isNotEmpty()) setImageViewBitmap(R.id.eyes_widget_note, EyesArt.text(ctx, note, 11f, softColor(ctx), room))
      setContentDescription(R.id.eyes_widget_row, "$name $note".trim())
      setContentDescription(R.id.eyes_widget_tick, "${if (row.done) "☑" else "☐"} $name")
      setOnClickFillInIntent(R.id.eyes_widget_row, Intent().putExtra("open", if (t.optString("days").isEmpty()) "todo" else "tasks"))
      setOnClickFillInIntent(
        R.id.eyes_widget_tick,
        Intent().putExtra("id", t.optString("id")).putExtra("daily", t.optString("days").isNotEmpty()).putExtra("day", today()).putExtra("on", !row.done),
      )
    }
  }

  private fun icon(ctx: Context, v: RemoteViews, key: String) {
    val picture = EyesArt.icon(ctx, key)
    v.setViewVisibility(R.id.eyes_widget_icon, if (picture == null) View.INVISIBLE else View.VISIBLE)
    if (picture != null) v.setImageViewBitmap(R.id.eyes_widget_icon, picture)
  }

  fun opening(ctx: Context, what: String): Intent = Intent(ctx, MainActivity::class.java).setAction("app.eyes.OPEN_$what").putExtra("eyesOpen", what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  private fun open(ctx: Context, what: String, code: Int): PendingIntent =
    PendingIntent.getActivity(
      ctx,
      code,
      opening(ctx, what),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  /** Ask the phone to put one on its home screen. */
  fun pin(ctx: Context, which: String) {
    val widget = when (which) {
      "tasks" -> EyesWidgetProvider::class.java
      "activity" -> EyesActivityWidgetProvider::class.java
      else -> return
    }
    if (canPin(ctx)) AppWidgetManager.getInstance(ctx).requestPinAppWidget(ComponentName(ctx, widget), null, null)
  }
  private fun canPin(ctx: Context) = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(ctx)?.isRequestPinAppWidgetSupported == true
  fun status(ctx: Context): JSONObject =
    JSONObject().put("canPin", canPin(ctx)).put("placed", AppWidgetManager.getInstance(ctx)?.let { widgets(ctx, it).size } ?: 0)
      .put("activity", AppWidgetManager.getInstance(ctx)?.let { calendars(ctx, it).size } ?: 0)
}

/** The app's letters and icons, drawn by the page (src/lib/widgetArt.ts): a widget has only the system's font. */
object EyesArt {
  internal class Glyph(val x: Int, val y: Int, val w: Int, val own: Boolean)
  internal class Sheet(val id: String, val size: Float, val up: Float, val height: Int, val picture: Bitmap, val glyphs: Map<String, Glyph>, val icons: Map<String, Bitmap>) {
    val longest = glyphs.keys.maxOfOrNull { it.length } ?: 1
  }
  /** A letter to set: from the sheet, or (not on it) in the system's font. */
  private class Letter(val text: String, val glyph: Glyph?, val w: Float)

  private var sheet: Sheet? = null
  private fun file(ctx: Context) = File(ctx.filesDir, "eyes-widget-art.json")
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("eyes_widget", Context.MODE_PRIVATE)

  /** Which one is kept here ('' = none). */
  fun id(ctx: Context): String = (prefs(ctx).getString("art", null) ?: "").filter { it.isLetterOrDigit() || it == '-' }

  @Synchronized
  fun set(ctx: Context, next: JSONObject) {
    try {
      val part = File(ctx.filesDir, "eyes-widget-art.part")
      part.writeText(next.toString())
      if (!part.renameTo(file(ctx))) return
      prefs(ctx).edit().putString("art", next.optString("id")).commit()
      sheet = null
    } catch (e: java.io.IOException) {
      // No room: the one before, or the system's font.
    }
  }

  private fun picture(base64: String): Bitmap? = try {
    val bytes = Base64.decode(base64, Base64.DEFAULT)
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
  } catch (e: IllegalArgumentException) {
    null
  }

  @Synchronized
  private fun get(ctx: Context): Sheet? {
    val id = id(ctx)
    if (id.isEmpty()) return null
    sheet?.let { if (it.id == id) return it }
    return read(file(ctx), id)?.also { sheet = it }
  }

  /** The letters kept in a file (the 桌寵 has its own). */
  internal fun read(from: File, id: String): Sheet? =
    try {
      val j = JSONObject(from.readText())
      val g = j.getJSONObject("glyphs")
      val i = j.getJSONObject("icons")
      Sheet(
        id, j.getDouble("size").toFloat(), j.getDouble("up").toFloat(), j.getInt("height"), picture(j.getString("sheet"))!!,
        g.keys().asSequence().associateWith { k -> g.getJSONArray(k).let { Glyph(it.getInt(0), it.getInt(1), it.getInt(2), it.optInt(3) == 1) } },
        i.keys().asSequence().mapNotNull { k -> picture(i.getString(k))?.let { k to it } }.toMap(),
      )
    } catch (e: Exception) {
      null
    }

  fun icon(ctx: Context, key: String): Bitmap? = get(ctx)?.icons?.get(key)

  /** Text as a picture: `size` in sp, at most `room` dp wide, on up to `lines` lines. */
  fun text(ctx: Context, text: String, size: Float, color: Int, room: Int, lines: Int = 1, bold: Boolean = false, strike: Boolean = false): Bitmap = text(ctx, text, size, color, room, lines, bold, strike, get(ctx))
  internal fun text(ctx: Context, text: String, size: Float, color: Int, room: Int, lines: Int, bold: Boolean, strike: Boolean, s: Sheet?): Bitmap {
    val m = ctx.resources.displayMetrics
    val px = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, m)
    val most = maxOf(room * m.density, px * 2)
    val k = if (s == null) 1f else px / s.size
    val own = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = px; this.color = color; isFakeBoldText = bold }
    val height = if (s == null) px * 1.25f else s.height * k
    val base = if (s == null) px * 0.98f else s.up * k
    val letter = { t: String -> s?.glyphs?.get(t).let { Letter(t, it, if (it != null) it.w * k else own.measureText(t)) } }

    val all = mutableListOf<Letter>()
    val flat = text.replace(Regex("\\s+"), " ").trim()
    var at = 0
    while (at < flat.length) {
      val one = Character.charCount(flat.codePointAt(at))
      var n = if (s == null) 0 else minOf(s.longest, flat.length - at)
      while (n > 0 && s?.glyphs?.containsKey(flat.substring(at, at + n)) != true) n--
      if (n == 0) n = one
      all.add(letter(flat.substring(at, at + n)))
      at += n
    }

    val set = mutableListOf<List<Letter>>()
    var from = 0
    while (from < all.size && set.size < lines) {
      var end = from
      var w = 0f
      while (end < all.size && w + all[end].w <= most) w += all[end++].w
      if (end == from) end++
      if (end < all.size) {
        if (set.size == lines - 1) {
          // No more lines: cut off.
          val dots = letter("…")
          while (end > from + 1 && w + dots.w > most) w -= all[--end].w
          set.add(all.subList(from, end) + dots)
          break
        }
        // Not in the middle of a word.
        val word = { l: Letter -> l.text.length == 1 && l.text[0].let { it.isLetterOrDigit() && it.code < 0x2E80 } }
        var cut = end
        while (cut > from && word(all[cut - 1]) && word(all[cut])) cut--
        if (cut > from) end = cut
      }
      set.add(all.subList(from, end))
      from = end
      while (from < all.size && all[from].text == " ") from++
    }

    val wide = (set.maxOfOrNull { l -> l.sumOf { it.w.toDouble() } } ?: 1.0).toFloat() + px * 0.12f
    val out = Bitmap.createBitmap(maxOf(1, Math.ceil(wide.toDouble()).toInt()), maxOf(1, Math.ceil((height * maxOf(1, set.size)).toDouble()).toInt()), Bitmap.Config.ARGB_8888)
    out.density = m.densityDpi
    val c = Canvas(out)
    val tint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG).apply { colorFilter = PorterDuffColorFilter(color, PorterDuff.Mode.SRC_IN) }
    val plain = Paint(Paint.FILTER_BITMAP_FLAG).apply { alpha = if (strike) 130 else 255 }
    set.forEachIndexed { row, line ->
      var x = 0f
      val y = row * height
      for (l in line) {
        val g = l.glyph
        if (g == null) c.drawText(l.text, x, y + base, own)
        else {
          // With the room around it: 4 pixels on each side of the sheet's letters.
          val src = Rect(g.x - 3, g.y, g.x + g.w + 3, g.y + s!!.height)
          val to = RectF(x - 3 * k, y, x + (g.w + 3) * k, y + height)
          c.drawBitmap(s.picture, src, to, if (g.own) plain else tint)
          if (bold && !g.own) c.drawBitmap(s.picture, src, to.apply { offset(px * 0.035f, 0f) }, tint)
        }
        x += l.w
      }
      if (strike) c.drawRect(0f, y + base - px * 0.38f, x, y + base - px * 0.38f + maxOf(2f, m.density), own)
    }
    return out
  }

  /** A month as a calendar of blocks, `room` by `high` dp at most. `levels`: see EyesWidget.levels. */
  fun month(ctx: Context, levels: List<Int>, lead: Int, today: Int, week: List<String>, room: Int, high: Int, on: Int, off: Int, frame: Int, soft: Int): Bitmap {
    val m = ctx.resources.displayMetrics
    val rows = (lead + levels.size + 6) / 7
    val gap = Math.round(4 * m.density)
    val names = week.map { if (it.isEmpty()) null else text(ctx, it, 10.5f, soft, 40) }
    val top = (names.maxOfOrNull { it?.height ?: 0 } ?: 0) + gap / 2
    val h = maxOf((((high * m.density) - top) / rows).toInt() - gap, Math.round(6 * m.density))
    // A little wider than high in a wide widget.
    val w = minOf(((room * m.density) / 7).toInt() - gap, h * 9 / 5).coerceAtLeast(1)
    val tall = minOf(h, w * 6 / 5)
    val edge = maxOf(2, Math.round(2 * m.density))
    val out = Bitmap.createBitmap((w + gap) * 7 + edge, top + (tall + gap) * rows + edge, Bitmap.Config.ARGB_8888)
    out.density = m.densityDpi
    val c = Canvas(out)
    val p = Paint()
    val half = (gap + edge) / 2f
    names.forEachIndexed { i, n -> if (n != null) c.drawBitmap(n, half + i * (w + gap) + (w - n.width) / 2f, 0f, null) }
    levels.forEachIndexed { i, level ->
      val x = half + (lead + i) % 7 * (w + gap)
      val y = top + half + (lead + i) / 7 * (tall + gap)
      if (i + 1 == today) {
        p.color = frame
        c.drawRect(x - edge, y - edge, x + w + edge, y + tall + edge, p)
      }
      // As the app's calendar: between the two colours.
      val part = when (level) { 4 -> 100; 3 -> 78; 2 -> 55; 1 -> 30; else -> 0 }
      val mix = { a: Int, b: Int -> (a * part + b * (100 - part)) / 100 }
      p.color = Color.rgb(mix(Color.red(on), Color.red(off)), mix(Color.green(on), Color.green(off)), mix(Color.blue(on), Color.blue(off)))
      if (level < 0) p.alpha = 90
      c.drawRect(x, y, x + w, y + tall, p)
    }
    return out
  }

  /** How much of today is done: a block for each task (at most 20 of them). */
  fun bar(ctx: Context, done: Int, of: Int, room: Int, on: Int, off: Int): Bitmap {
    val m = ctx.resources.displayMetrics
    val n = of.coerceIn(1, 20)
    val full = if (done >= of) n else done * n / of
    val w = maxOf(1, (room * m.density).toInt())
    val h = maxOf(1, (8 * m.density).toInt())
    val gap = 3 * m.density
    val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    out.density = m.densityDpi
    val c = Canvas(out)
    val p = Paint()
    val each = (w - gap * (n - 1)) / n
    for (i in 0 until n) {
      p.color = if (i < full) on else off
      c.drawRect(Math.round(i * (each + gap)).toFloat(), 0f, Math.round(i * (each + gap) + each).toFloat(), h.toFloat(), p)
    }
    return out
  }
}

class EyesWidgetProvider : AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      TICK -> {
        intent.getStringExtra("open")?.let {
          // Allowed from here: the launcher, on screen, sent this.
          context.startActivity(EyesWidget.opening(context, it))
          return
        }
        val id = intent.getStringExtra("id") ?: return
        EyesWidget.tick(context, id, intent.getBooleanExtra("daily", false), intent.getStringExtra("day") ?: return, intent.getBooleanExtra("on", true))
      }
      TAB -> EyesWidget.choose(context, intent.getIntExtra("widget", 0), intent.getBooleanExtra("todo", false))
      DAY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> EyesWidget.update(context)
      else -> super.onReceive(context, intent)
    }
  }

  /** Made wider or narrower: its text is set again. */
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle?) = EyesWidget.update(context)

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = EyesWidget.update(context)

  companion object {
    const val TICK = "app.eyes.WIDGET_TICK"
    const val TAB = "app.eyes.WIDGET_TAB"
    const val DAY = "app.eyes.WIDGET_DAY"
  }
}

class EyesActivityWidgetProvider : AppWidgetProvider() {
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle?) = EyesWidget.update(context)

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = EyesWidget.update(context)
}

class EyesWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = EyesWidgetRows(applicationContext, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0))
}

class EyesWidgetRows(private val ctx: Context, private val id: Int) : RemoteViewsService.RemoteViewsFactory {
  private var rows: List<EyesWidget.Row> = emptyList()
  private var wide = 300

  override fun onCreate() {}
  override fun onDataSetChanged() {
    rows = EyesWidget.rows(ctx).let { if (EyesWidget.todoTab(ctx, id)) it.second else it.first }
    wide = EyesWidget.width(ctx, id)
  }
  override fun onDestroy() {}
  override fun getCount() = rows.size
  // The launcher can ask for a row that has just gone.
  override fun getViewAt(position: Int): RemoteViews? = rows.getOrNull(position)?.let { EyesWidget.view(ctx, it, wide) }
  override fun getLoadingView(): RemoteViews? = null
  override fun getViewTypeCount() = 1
  override fun getItemId(position: Int) = rows.getOrNull(position)?.let { it.task.optString("id").hashCode().toLong() } ?: position.toLong()
  override fun hasStableIds() = true
}
