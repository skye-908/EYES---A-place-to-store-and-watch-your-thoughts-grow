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

  /** A task, or the head of a kind of them (`first`: no line above it). */
  class Row(val head: String?, val task: JSONObject?, val done: Boolean, val part: String = "", val icon: String = "", val first: Boolean = false)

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
    val head = { name: String, icon: String, list: List<Row>, first: Boolean -> Row(d.optString(name), null, false, "${list.count { it.done }}/${list.size}", icon, first) }
    return (if (daily.isEmpty()) daily else listOf(head("dailyName", "🔁", daily, true)) + daily) +
      (if (todo.isEmpty()) todo else listOf(head("todoName", "📝", todo, daily.isEmpty())) + todo)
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
    ids.forEach { manager.updateAppWidget(it, views(ctx, it)) }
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

  /** How wide a widget is now, in dp. */
  fun width(ctx: Context, id: Int): Int {
    val o = AppWidgetManager.getInstance(ctx)?.getAppWidgetOptions(id)
    val key = if (ctx.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH
    return (o?.getInt(key) ?: 0).let { if (it > 0) it.coerceIn(130, 700) else 300 }
  }

  @Suppress("DEPRECATION")
  fun views(ctx: Context, id: Int): RemoteViews {
    val v = RemoteViews(ctx.packageName, R.layout.eyes_widget)
    val d = data(ctx)
    val wide = width(ctx, id)
    val rows = rows(ctx).filter { it.task != null }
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
    v.setViewVisibility(R.id.eyes_widget_bar, if (rows.isEmpty()) View.GONE else View.VISIBLE)
    if (rows.isNotEmpty()) v.setImageViewBitmap(R.id.eyes_widget_bar, EyesArt.bar(ctx, done, rows.size, wide - 28, accent, color(ctx, "panel", "#374914")))
    val say = d?.optString("empty") ?: ctx.getString(R.string.eyes_widget_start)
    v.setImageViewBitmap(R.id.eyes_widget_say, EyesArt.text(ctx, say, 14.5f, softColor(ctx), wide - 36, 3))
    v.setContentDescription(R.id.eyes_widget_empty, say)

    v.setOnClickPendingIntent(R.id.eyes_widget_title, open(ctx, "tasks", 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_empty, open(ctx, "tasks", 2))
    v.setOnClickPendingIntent(R.id.eyes_widget_new, open(ctx, "new", 3))
    // Each widget its own list: they can differ in width.
    v.setRemoteAdapter(R.id.eyes_widget_list, Intent(ctx, EyesWidgetService::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).setData(Uri.parse("eyes-widget:$id")))
    v.setEmptyView(R.id.eyes_widget_list, R.id.eyes_widget_empty)
    // Each row adds which task it is: that needs a changeable intent (only ever to this app's own receiver).
    val change = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
    v.setPendingIntentTemplate(
      R.id.eyes_widget_list,
      PendingIntent.getBroadcast(ctx, 4, Intent(ctx, EyesWidgetProvider::class.java).setAction(EyesWidgetProvider.TICK), change or PendingIntent.FLAG_UPDATE_CURRENT),
    )
    return v
  }

  fun view(ctx: Context, row: Row, wide: Int): RemoteViews {
    if (row.task == null) {
      return RemoteViews(ctx.packageName, R.layout.eyes_widget_head).apply {
        setViewVisibility(R.id.eyes_widget_line, if (row.first) View.GONE else View.VISIBLE)
        setInt(R.id.eyes_widget_line, "setColorFilter", accentColor(ctx))
        icon(ctx, this, row.icon)
        setImageViewBitmap(R.id.eyes_widget_head, EyesArt.text(ctx, row.head ?: "", 14f, accentColor(ctx), wide - 110, bold = true))
        setImageViewBitmap(R.id.eyes_widget_part, EyesArt.text(ctx, row.part, 13f, softColor(ctx), 60))
        setContentDescription(R.id.eyes_widget_section, "${row.head} ${row.part}")
      }
    }
    val t = row.task
    val name = t.optString("name")
    val note = t.optString("note")
    // Beside the text: the widget's and the card's edges, the icon and the box.
    val room = wide - 12 - 12 - 22 - (if (wide < NARROW) 0 else 30) - 19 - 22
    return RemoteViews(ctx.packageName, R.layout.eyes_widget_task).apply {
      setInt(R.id.eyes_widget_card, "setColorFilter", color(ctx, "panel", "#374914"))
      setInt(R.id.eyes_widget_card, "setImageAlpha", if (row.done) 120 else 255)
      icon(ctx, this, t.optString("icon"))
      if (wide < NARROW) setViewVisibility(R.id.eyes_widget_icon, View.GONE)
      setInt(R.id.eyes_widget_icon, "setImageAlpha", if (row.done) 110 else 255)
      setImageViewResource(R.id.eyes_widget_box, if (row.done) R.drawable.eyes_widget_on else R.drawable.eyes_widget_off)
      val own = parse(t.optString("color"), accentColor(ctx))
      setInt(R.id.eyes_widget_box, "setColorFilter", if (row.done || t.optString("color").isNotEmpty()) own else softColor(ctx))
      setImageViewBitmap(R.id.eyes_widget_name, EyesArt.text(ctx, name, 15.5f, if (row.done) softColor(ctx) else textColor(ctx), room, 2, strike = row.done))
      setViewVisibility(R.id.eyes_widget_note, if (note.isEmpty()) View.GONE else View.VISIBLE)
      if (note.isNotEmpty()) setImageViewBitmap(R.id.eyes_widget_note, EyesArt.text(ctx, note, 12f, softColor(ctx), room))
      setContentDescription(R.id.eyes_widget_row, "${if (row.done) "✓ " else ""}$name $note".trim())
      setOnClickFillInIntent(
        R.id.eyes_widget_row,
        Intent().putExtra("id", t.optString("id")).putExtra("daily", t.optString("days").isNotEmpty()).putExtra("day", today()).putExtra("on", !row.done),
      )
    }
  }

  private fun icon(ctx: Context, v: RemoteViews, key: String) {
    val picture = EyesArt.icon(ctx, key)
    v.setViewVisibility(R.id.eyes_widget_icon, if (picture == null) View.INVISIBLE else View.VISIBLE)
    if (picture != null) v.setImageViewBitmap(R.id.eyes_widget_icon, picture)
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

/** The app's letters and icons, drawn by the page (src/lib/widgetArt.ts): a widget has only the system's font. */
object EyesArt {
  private class Glyph(val x: Int, val y: Int, val w: Int, val own: Boolean)
  private class Sheet(val id: String, val size: Float, val up: Float, val height: Int, val picture: Bitmap, val glyphs: Map<String, Glyph>, val icons: Map<String, Bitmap>) {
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
    return try {
      val j = JSONObject(file(ctx).readText())
      val g = j.getJSONObject("glyphs")
      val i = j.getJSONObject("icons")
      Sheet(
        id, j.getDouble("size").toFloat(), j.getDouble("up").toFloat(), j.getInt("height"), picture(j.getString("sheet"))!!,
        g.keys().asSequence().associateWith { k -> g.getJSONArray(k).let { Glyph(it.getInt(0), it.getInt(1), it.getInt(2), it.optInt(3) == 1) } },
        i.keys().asSequence().mapNotNull { k -> picture(i.getString(k))?.let { k to it } }.toMap(),
      ).also { sheet = it }
    } catch (e: Exception) {
      null
    }
  }

  fun icon(ctx: Context, key: String): Bitmap? = get(ctx)?.icons?.get(key)

  /** Text as a picture: `size` in sp, at most `room` dp wide, on up to `lines` lines. */
  fun text(ctx: Context, text: String, size: Float, color: Int, room: Int, lines: Int = 1, bold: Boolean = false, strike: Boolean = false): Bitmap {
    val m = ctx.resources.displayMetrics
    val px = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, m)
    val most = maxOf(room * m.density, px * 2)
    val s = get(ctx)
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
        val id = intent.getStringExtra("id") ?: return
        EyesWidget.tick(context, id, intent.getBooleanExtra("daily", false), intent.getStringExtra("day") ?: return, intent.getBooleanExtra("on", true))
      }
      DAY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> EyesWidget.update(context)
      else -> super.onReceive(context, intent)
    }
  }

  /** Made wider or narrower: its text is set again. */
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle?) = EyesWidget.update(context)

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = EyesWidget.update(context)

  companion object {
    const val TICK = "app.eyes.WIDGET_TICK"
    const val DAY = "app.eyes.WIDGET_DAY"
  }
}

class EyesWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = EyesWidgetRows(applicationContext, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0))
}

class EyesWidgetRows(private val ctx: Context, private val id: Int) : RemoteViewsService.RemoteViewsFactory {
  private var rows: List<EyesWidget.Row> = emptyList()
  private var wide = 300

  override fun onCreate() {}
  override fun onDataSetChanged() {
    rows = EyesWidget.rows(ctx)
    wide = EyesWidget.width(ctx, id)
  }
  override fun onDestroy() {}
  override fun getCount() = rows.size
  // The launcher can ask for a row that has just gone.
  override fun getViewAt(position: Int): RemoteViews? = rows.getOrNull(position)?.let { EyesWidget.view(ctx, it, wide) }
  override fun getLoadingView(): RemoteViews? = null
  override fun getViewTypeCount() = 2
  override fun getItemId(position: Int) = rows.getOrNull(position)?.let { (it.task?.optString("id") ?: "head${it.icon}").hashCode().toLong() } ?: position.toLong()
  override fun hasStableIds() = true
}
