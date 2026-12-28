import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.content.pm.ApplicationInfo
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.util.Base64
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.ByteArrayInputStream
import java.io.File
import java.util.Calendar
import java.util.Locale
import java.util.UUID
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import org.json.JSONArray
import org.json.JSONObject

// The 桌寵 over the phone's other apps (see scripts/android-pet.mjs, src/lib/phonePet.ts).
//
// EyesPetService draws it, in a process of its own (":pet") with no web page in it: small, and
// it stays when EYES is closed. A tap opens EyesPetPanel, a see-through page of the app where
// it is asked; that one is in the app's process, where the notes can be read.
// The two sides only share files (EyesPet.dir): what the app wants, the pet's picture, what it
// can say (with the app's letters for it), and whether it was put away on the phone.

object EyesPet {
  const val AWAY = "app.eyes.PET_AWAY"
  /** What to say now, on the intent that starts it. */
  const val SAY = "say"
  fun dir(ctx: Context) = File(ctx.filesDir, "eyes-pet").apply { mkdirs() }
  private fun config(ctx: Context) = File(dir(ctx), "config.json")
  fun away(ctx: Context) = File(dir(ctx), "away")
  fun sheet(ctx: Context) = File(dir(ctx), "sheet")
  fun letters(ctx: Context) = File(dir(ctx), "letters")
  private fun ticks(ctx: Context) = File(dir(ctx), "ticks.json")

  /** What was ticked in the widget and EYES has not taken yet (a file: the pet is in another process). */
  fun ticked(ctx: Context, list: JSONArray) = try {
    write(ticks(ctx), list.toString().toByteArray())
  } catch (e: java.io.IOException) {
    // (It would ask about a task that is done.)
  }
  fun ticksLeft(ctx: Context): JSONArray = try {
    JSONArray(ticks(ctx).readText())
  } catch (e: Exception) {
    JSONArray()
  }

  fun allowed(ctx: Context): Boolean = Settings.canDrawOverlays(ctx)

  /** 使用情況存取權: it may know which app is in front. */
  @Suppress("DEPRECATION")
  fun mayWatch(ctx: Context): Boolean = try {
    val ops = ctx.getSystemService(AppOpsManager::class.java)
    val op = AppOpsManager.OPSTR_GET_USAGE_STATS
    val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(op, Process.myUid(), ctx.packageName) else ops.checkOpNoThrow(op, Process.myUid(), ctx.packageName)
    mode == AppOpsManager.MODE_ALLOWED
  } catch (e: Exception) {
    false
  }

  /** Tasks were ticked in the widget: a word for it (once, for several in a row). */
  fun cheer(ctx: Context) {
    val want = wanted(ctx) ?: return
    val now = SystemClock.elapsedRealtime()
    if (!want.optBoolean("on") || !want.optBoolean("talk", true) || away(ctx).exists() || (cheered > 0 && now - cheered < 20_000)) return
    val line = EyesSays.line(want.optJSONObject("says")?.optJSONObject("cues")?.optJSONArray("done")) ?: return
    cheered = now
    start(ctx, line)
  }
  private var cheered = 0L

  /** What the app wants; null before the first time. */
  fun wanted(ctx: Context): JSONObject? = try {
    JSONObject(config(ctx).readText())
  } catch (e: Exception) {
    null
  }

  /** The look the picture here is of. */
  fun look(ctx: Context): String = wanted(ctx)?.optString("id") ?: ""

  private fun write(file: File, bytes: ByteArray) {
    val part = File(file.path + ".part")
    part.writeBytes(bytes)
    part.renameTo(file)
  }

  /** From the page: on or off, the picture and the letters when they are others, the words. */
  fun set(ctx: Context, next: JSONObject) {
    val before = wanted(ctx)
    val picture = next.optString("sheet")
    next.remove("sheet")
    if (picture.isNotEmpty()) write(sheet(ctx), Base64.decode(picture, Base64.DEFAULT)) else next.put("id", before?.optString("id") ?: "")
    val art = next.remove("letters") as? JSONObject
    if (art != null) write(letters(ctx), art.toString().toByteArray())
    next.put("letters", art?.optString("id") ?: before?.optString("letters") ?: "")
    if (!next.has("says")) before?.optJSONObject("says")?.let { next.put("says", it) }
    val say = next.remove("say") as? String
    val on = next.optBoolean("on")
    if (!on) away(ctx).delete()
    write(config(ctx), next.toString().toByteArray())
    if (on && !away(ctx).exists()) start(ctx, say) else ctx.stopService(Intent(ctx, EyesPetService::class.java))
  }

  /** EYES is opened: one that was put away on the phone is back. */
  fun opened(ctx: Context) {
    if (away(ctx).delete() && wanted(ctx)?.optBoolean("on") == true) start(ctx)
  }

  fun start(ctx: Context, say: String? = null) {
    if (!allowed(ctx) || !sheet(ctx).exists()) return
    val intent = Intent(ctx, EyesPetService::class.java)
    if (!say.isNullOrEmpty()) intent.putExtra(SAY, say)
    try {
      if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
    } catch (e: Exception) {
      // Not now (the phone does not let it from the background): with the app's next start.
    }
  }

  fun status(ctx: Context): JSONObject = JSONObject().put("allowed", allowed(ctx)).put("usage", mayWatch(ctx)).put("id", look(ctx)).put("letters", wanted(ctx)?.optString("letters") ?: "")

  /** EYES itself is what is on the screen. (The pet is in a process of its own.) */
  fun inside(ctx: Context): Boolean = try {
    ctx.getSystemService(ActivityManager::class.java).runningAppProcesses.orEmpty()
      .any { it.processName == ctx.packageName && it.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND }
  } catch (e: Exception) {
    false
  }

  /** Known only inside the app: what opens a page in it comes from its own panel. */
  fun key(ctx: Context): String {
    val file = File(dir(ctx), "key")
    if (!file.exists()) write(file, UUID.randomUUID().toString().toByteArray())
    return file.readText()
  }
}

/** After a restart of the phone or an update of the app. */
class EyesPetReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (EyesPet.wanted(ctx)?.optBoolean("on") == true && !EyesPet.away(ctx).exists()) EyesPet.start(ctx)
  }
}

/** What it says by itself, picked with the app closed: the same as src/lib/petSays.ts. */
object EyesSays {
  class Say(val text: String, val to: JSONObject?)
  /** Tests set these. */
  internal var clock: () -> Long = System::currentTimeMillis
  internal var random: () -> Float = { Random.nextFloat() }
  private var last = ""

  private fun each(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }
  private fun lines(a: JSONArray?): List<String> = if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) }.filter { it.isNotEmpty() }
  private fun say(o: JSONObject) = Say(o.optString("text"), o.optJSONObject("to"))

  fun pick(says: JSONObject, ticks: JSONArray): Say? {
    val now = Calendar.getInstance().apply { timeInMillis = clock() }
    val day = String.format(Locale.ROOT, "%04d-%02d-%02d", now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH))
    val weekday = "${now.get(Calendar.DAY_OF_WEEK) - 1}"
    val daily = each(says.optJSONArray("daily")).filter { t ->
      // Ticked in the widget, with EYES closed.
      val tick = each(ticks).lastOrNull { it.optString("id") == t.optString("id") && it.optString("day") == day }
      t.optString("days").contains(weekday) && !(tick?.optBoolean("on") ?: lines(t.optJSONArray("did")).contains(day))
    }
    val hour = now.get(Calendar.HOUR_OF_DAY)
    val greet = lines(says.optJSONArray("greet")).getOrNull(if (hour < 5) 0 else if (hour < 12) 1 else if (hour < 18) 2 else 3)
    return one(listOf(daily.map(::say), each(says.optJSONArray("later")).map(::say), each(says.optJSONArray("shared")).map(::say), listOfNotNull(greet).map { Say(it, null) }))
  }
  /** One of these, another than last time if there is one. */
  fun line(a: JSONArray?): String? = one(listOf(lines(a).map { Say(it, null) }))?.text
  fun back(says: JSONObject): Say? = one(listOf(lines(says.optJSONArray("back")).map { Say(it, null) }))

  /** One of the kinds there is something of, then one of it; another than last time if there is one. */
  private fun one(kinds: List<List<Say>>): Say? {
    val other = kinds.map { k -> k.filter { it.text != last } }.filter { it.isNotEmpty() }
    val from = other.ifEmpty { kinds.filter { it.isNotEmpty() } }
    if (from.isEmpty()) return null
    val any = { n: Int -> (random() * n).toInt().coerceIn(0, n - 1) }
    val kind = from[any(from.size)]
    return kind[any(kind.size)].also { last = it.text }
  }
}

/**
 * When it says something of the app in front: the same as `Watcher` in src/lib/petCues.ts, by
 * the table the page handed over. Nothing of what it sees is kept.
 */
class EyesCues(private val random: () -> Float = { Random.nextFloat() }) {
  class Cue(o: JSONObject) {
    val id: String = o.optString("id")
    val place: String = o.optString("place")
    val after = (o.optDouble("after", 0.0) * MIN).toLong()
    val every = o.optBoolean("every")
    val chance = o.optDouble("chance", 1.0).toFloat()
    val rest = (o.optDouble("rest", 0.0) * MIN).toLong()
    val over = o.optBoolean("over")
    val lines: JSONArray? = o.optJSONArray("lines")
  }
  private class Visit(var last: Long) {
    var front = 0L
    var opened = false
    val fired = HashMap<String, Int>()
  }

  private var cues = emptyList<Cue>()
  private var places = emptyList<JSONObject>()
  private var mine = emptyList<JSONObject>()
  private var at: String? = null
  private var asked = 0L
  private val visits = HashMap<String, Visit>()
  private val said = HashMap<String, Long>()
  private var due: Pair<Cue, Long>? = null
  val table get() = cues.isNotEmpty()

  private fun each(a: JSONArray?): List<JSONObject> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it) }
  private fun has(a: JSONArray?, s: String) = a != null && (0 until a.length()).any { a.optString(it) == s }
  fun use(table: JSONObject?, own: JSONArray?) {
    cues = each(table?.optJSONArray("cues")).map(::Cue)
    places = each(table?.optJSONArray("places"))
    mine = each(own)
  }

  /** Where someone is in this app, called so on the phone; null: nowhere there is a word for. */
  fun placeOf(app: String, name: String, game: Boolean): String? {
    val n = name.trim().lowercase(Locale.ROOT)
    mine.firstOrNull { val m = it.optString("name").trim().lowercase(Locale.ROOT); m.isNotEmpty() && n.contains(m) }?.let { return it.optString("place") }
    return places.firstOrNull { has(it.optJSONArray("apps"), app) }?.optString("id")
      ?: places.firstOrNull { has(it.optJSONArray("names"), n) }?.optString("id")
      ?: if (game) "game" else null
  }
  /** Not the place for idle talk (at the wheel). */
  fun hush(): Boolean = places.any { it.optString("id") == at && it.optBoolean("hush") }

  /** `free`: it could say this one now; if not, it is kept for a while. */
  fun see(place: String?, now: Long, free: (Cue) -> Boolean): Cue? {
    if (now - asked > MIN) at = null
    val same = place != null && place == at
    val passed = if (same) now - asked else 0
    at = place
    asked = now
    if (!same) due = null
    if (place == null) return null
    val away = (places.firstOrNull { it.optString("id") == place }?.optDouble("away", 0.0) ?: 0.0) * MIN
    var v = visits[place]
    if (v == null || (!same && now - v.last > away)) v = Visit(now).also { visits[place] = it }
    v.last = now
    v.front += passed
    // (Seen twice: not one that is only passed on the way to another.)
    if (same) {
      for (c in cues) {
        if (c.place != place) continue
        val n = v.fired[c.id] ?: 0
        if (if (c.after > 0) (n > 0 && !c.every) || v.front < c.after * (n + 1) else v.opened) continue
        if (c.after > 0) v.fired[c.id] = n + 1
        val before = said[c.id]
        if ((before != null && now - before < c.rest) || random() >= c.chance) continue
        due = c to now
      }
      v.opened = true
    }
    val (c, since) = due ?: return null
    if (c.after == 0L && now - since > LATE) {
      due = null
      return null
    }
    if (!free(c)) return null
    due = null
    said[c.id] = now
    return c
  }

  companion object {
    const val MIN = 60_000L
    /** What is said on opening something is not said later than this. */
    const val LATE = 30_000L
  }
}

/** The eye: frames of 104 by 72, 8 to a row (as in src/components/PetArt.tsx). */
@SuppressLint("ViewConstructor")
class EyesPetView(ctx: Context) : View(ctx) {
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  private val from = Rect()
  private val to = Rect()
  private val clock = Handler(Looper.getMainLooper())
  private var picture: Bitmap? = null
  private var left = ArrayDeque<IntArray>()
  private var row = 0
  private var col = 0
  private var running = false
  var still = false
  var mood = "idle"
    private set

  private val step = object : Runnable {
    override fun run() {
      if (!running) return
      if (left.isEmpty()) left.addAll(play(mood))
      val f = left.removeFirst()
      show(f[0], f[1])
      if (!still) clock.postDelayed(this, f[2].toLong())
    }
  }

  private fun show(r: Int, c: Int) {
    if (r == row && c == col) return
    row = r
    col = c
    invalidate()
  }

  private fun line(r: Int, n: Int, ms: Int) = List(n) { intArrayOf(r, it, ms) }
  private fun play(mood: String): List<IntArray> = when (mood) {
    "think" -> line(9, 8, 110)
    "sleep" -> line(8, 6, 900)
    "left" -> line(2, 8, 110)
    "right" -> line(1, 8, 110)
    else -> {
      // Open for a while, now and then a glance aside, and a blink.
      val rest = { intArrayOf(0, 0, 1800 + Random.nextInt(2600)) }
      val aside = if (Random.nextInt(10) < 4) listOf(intArrayOf(10, Random.nextInt(8), 900)) else emptyList()
      listOf(rest()) + aside + rest() + listOf(intArrayOf(3, 3, 60), intArrayOf(3, 1, 50), intArrayOf(3, 2, 90), intArrayOf(3, 1, 50), intArrayOf(3, 3, 60))
    }
  }

  fun use(next: Bitmap?) {
    picture = next
    invalidate()
  }

  fun feel(next: String) {
    if (next == mood) return
    mood = next
    left.clear()
    clock.removeCallbacks(step)
    if (running) step.run()
  }

  /** (Nothing is drawn while the screen is off.) */
  fun run(on: Boolean) {
    if (on == running) return
    running = on
    clock.removeCallbacks(step)
    if (on) step.run()
  }

  override fun onDraw(canvas: Canvas) {
    val b = picture ?: return
    val w = b.width / 8
    val h = b.height / 11
    from.set(col * w, row * h, (col + 1) * w, (row + 1) * h)
    to.set(paddingLeft, paddingTop, width - paddingRight, height - paddingBottom)
    canvas.drawBitmap(b, from, to, paint)
  }
}

/**
 * Nothing to see: a dot (a line, on an older Android) that is told whether the phone's status
 * bar is there. It is not while a video or a game fills the screen.
 */
@SuppressLint("ViewConstructor")
class EyesPetProbe(ctx: Context, private val told: (Boolean) -> Unit) : View(ctx) {
  /** Only a bar that has been there can go: some screens have none. */
  private var had = false
  private fun tell(shown: Boolean) {
    if (shown) had = true
    if (had) told(shown)
  }

  override fun onApplyWindowInsets(insets: WindowInsets): WindowInsets {
    if (Build.VERSION.SDK_INT >= 30) tell(insets.isVisible(WindowInsets.Type.statusBars()))
    return super.onApplyWindowInsets(insets)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    // Before Android 11: it begins under the bar, or at the top without one.
    if (Build.VERSION.SDK_INT < 30) post { tell(IntArray(2).also(::getLocationOnScreen)[1] > 0) }
  }
}

/** What it says, in a bubble with its corner towards the pet; and the way to ask it, when it was tapped. */
@SuppressLint("ViewConstructor")
class EyesPetBubble(ctx: Context, text: Bitmap, ask: Bitmap?, colors: JSONObject?, said: String, askWord: String, onText: (() -> Unit)?, onAsk: () -> Unit) : LinearLayout(ctx) {
  private fun dp(n: Int) = (n * resources.displayMetrics.density).roundToInt()
  private fun shape(fill: Int, line: Int, round: Int) = GradientDrawable().apply { setColor(fill); cornerRadius = dp(round).toFloat(); if (line != 0) setStroke(maxOf(1, dp(1)), line) }

  init {
    orientation = VERTICAL
    setPadding(dp(14), dp(12), dp(14), dp(12))
    background = shape(EyesWidget.parse(colors?.optString("panel"), 0xFF374914.toInt()), EyesWidget.parse(colors?.optString("line"), 0xFF4D5A52.toInt()), 16)
    contentDescription = said
    addView(ImageView(ctx).apply {
      setImageBitmap(text)
      contentDescription = said
      if (onText != null) setOnClickListener { onText() }
    }, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
    if (ask != null) addView(FrameLayout(ctx).apply {
      background = shape(EyesWidget.parse(colors?.optString("accent"), 0xFF54A724.toInt()), 0, 10)
      setPadding(dp(14), dp(8), dp(14), dp(8))
      contentDescription = askWord
      addView(ImageView(ctx).apply { setImageBitmap(ask) }, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
      setOnClickListener { onAsk() }
    }, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10); gravity = Gravity.END })
  }
}

class EyesPetService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val windows get() = getSystemService(WindowManager::class.java)
  private val places get() = getSharedPreferences("eyes_pet_place", MODE_PRIVATE)
  private var eye: EyesPetView? = null
  private var at: WindowManager.LayoutParams? = null
  private var bin: TextView? = null
  private var shownAsForeground = false
  private var asked = false
  private var motion = true
  private var drifts = true
  /** It says things by itself; also by which app is in front. */
  private var talks = true
  private var aware = false
  /** Of the bubble, and what is not about its moving (see `calm`). */
  private val talk = Handler(Looper.getMainLooper())
  private var says: JSONObject? = null
  private var words = JSONObject()
  private var letters: EyesArt.Sheet? = null

  private fun dp(n: Int) = (n * resources.displayMetrics.density).roundToInt()
  private val wide get() = dp(W)
  private val high get() = dp(H)

  // ---- life

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == EyesPet.AWAY) {
      putAway()
      return START_NOT_STICKY
    }
    val want = EyesPet.wanted(this)
    val on = want != null && want.optBoolean("on") && EyesPet.allowed(this) && !EyesPet.away(this).exists()
    // First it is on the screen, then the service is a foreground one: from Android 15 that is
    // the order in which the phone allows it.
    val out = on && put(want!!)
    foreground(want)
    if (!out) {
      stopSelf()
      return START_NOT_STICKY
    }
    intent?.getStringExtra(EyesPet.SAY)?.let { line -> talk.post { say(EyesSays.Say(line, null)) } }
    return START_STICKY
  }

  private fun foreground(want: JSONObject?) {
    val words = want?.optJSONObject("words") ?: JSONObject()
    val notes = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      notes.createNotificationChannel(NotificationChannel("eyes_pet", words.optString("title", "EYES"), NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) })
    }
    val fixed = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val ask = PendingIntent.getActivity(this, 21, EyesPetPanel.intent(this), fixed)
    val away = PendingIntent.getService(this, 22, Intent(this, EyesPetService::class.java).setAction(EyesPet.AWAY), fixed)
    val note: Notification = NotificationCompat.Builder(this, "eyes_pet")
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle(words.optString("title", "EYES"))
      .setContentText(words.optString("text"))
      .setContentIntent(ask)
      .addAction(0, words.optString("ask", "?"), ask)
      .addAction(0, words.optString("away", "×"), away)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setOngoing(true)
      .setShowWhen(false)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(NOTE, note)
      shownAsForeground = true
    } catch (e: Exception) {
      // Started again by the phone itself, which may not allow it yet: once it is on the screen.
      if (!shownAsForeground && !asked) {
        asked = true
        talk.postDelayed({ if (eye != null) foreground(want) }, 1500)
      }
    }
  }

  /** Put away on the phone: it stays away until EYES is opened again. */
  private fun putAway() {
    try {
      EyesPet.away(this).writeText("1")
    } catch (e: Exception) {
      // (Then it comes back with the app.)
    }
    remove()
    stopSelf()
  }

  override fun onDestroy() {
    remove()
    super.onDestroy()
  }

  // Bound while it is being asked: its panel has an eye of its own.
  override fun onBind(intent: Intent?): IBinder {
    panel = true
    hide()
    return Binder()
  }
  override fun onRebind(intent: Intent?) {
    panel = true
    hide()
  }
  override fun onUnbind(intent: Intent?): Boolean {
    panel = false
    hide()
    return true
  }
  /** Its panel is open; something fills the screen (a video, a game). */
  private var panel = false
  private var full = false
  /** It is saying something over that all the same: then a touch goes through it. */
  private var over = false
  private fun hide() {
    val v = eye ?: return
    val yes = panel || (full && !over)
    if (yes == (v.visibility != View.VISIBLE)) return
    if (yes) hush()
    v.visibility = if (yes) View.INVISIBLE else View.VISIBLE
    calm.run()
  }

  private var probe: EyesPetProbe? = null
  /** Once the bar has stayed away, or come back, for a moment. */
  private var next = false
  private val settle = Runnable {
    full = next
    hide()
  }
  private fun bar(shown: Boolean) {
    next = !shown
    talk.removeCallbacks(settle)
    if (next != full) talk.postDelayed(settle, 350)
  }

  // ---- on the screen

  private val screen = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_USER_PRESENT) {
        // Unlocked: once the screen under it is there.
        talk.postDelayed({ if (awake && bubble == null) says?.let(EyesSays::back)?.let(::say) }, 700)
        return
      }
      awake = intent.action == Intent.ACTION_SCREEN_ON
      if (!awake) hush()
      calm.run()
      look()
    }
  }
  private var awake = true

  @SuppressLint("ClickableViewAccessibility")
  private fun put(want: JSONObject): Boolean {
    val b = try {
      BitmapFactory.decodeFile(EyesPet.sheet(this).path, BitmapFactory.Options().apply { inScaled = false })
    } catch (e: Exception) {
      null
    } ?: return false
    motion = want.optBoolean("motion", true) && (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())
    drifts = want.optBoolean("drift", true)
    talks = want.optBoolean("talk", true)
    aware = talks && want.optBoolean("aware")
    words = want.optJSONObject("words") ?: JSONObject()
    says = want.optJSONObject("says")
    cues.use(says?.optJSONObject("cues"), want.optJSONArray("mine"))
    want.optString("letters").let { id -> if (id.isNotEmpty() && id != letters?.id) letters = EyesArt.read(EyesPet.letters(this), id) }
    val had = eye
    val v = had ?: EyesPetView(this)
    v.still = !motion
    v.use(b)
    v.contentDescription = words.optString("title")
    if (had == null) {
      v.setPadding(dp(PAD), dp(PAD), dp(PAD), dp(PAD))
      // (Told of each touch beside it, though not where: something is being done on the phone.)
      val p = layout(wide, high, WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH)
      v.setOnTouchListener(::touch)
      // (As a screen reader presses it.)
      v.setOnClickListener { tapped() }
      val spot = home(p)
      p.x = spot.first
      p.y = spot.second
      try {
        windows.addView(v, p)
      } catch (e: Exception) {
        return false // the permission was taken back
      }
      eye = v
      at = p
      full = false
      watch()
      awake = getSystemService(PowerManager::class.java).isInteractive
      registerReceiver(screen, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_USER_PRESENT) })
    }
    calm.run()
    look()
    return true
  }

  private fun watch() {
    val o = EyesPetProbe(this, ::bar)
    val l = layout(1, if (Build.VERSION.SDK_INT >= 30) 1 else WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
    // (Where the camera is, too: else its top would never be the screen's.)
    if (Build.VERSION.SDK_INT in 28..29) l.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
    try {
      windows.addView(o, l)
      probe = o
    } catch (e: Exception) {
      // It stays out over everything.
    }
  }

  private fun remove() {
    val v = eye ?: return
    eye = null
    main.removeCallbacksAndMessages(null)
    talk.removeCallbacksAndMessages(null)
    hush()
    adrift = null
    v.run(false)
    drop(v)
    probe?.let(::drop)
    probe = null
    hideBin()
    try {
      unregisterReceiver(screen)
    } catch (e: Exception) {
      // (Not registered.)
    }
  }
  private fun drop(v: View) {
    try {
      windows.removeView(v)
    } catch (e: Exception) {
      // (Not there.)
    }
  }

  @Suppress("DEPRECATION")
  private fun layout(w: Int, h: Int, more: Int) = WindowManager.LayoutParams(
    w, h,
    if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE,
    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or more,
    PixelFormat.TRANSLUCENT,
  ).apply { gravity = Gravity.TOP or Gravity.START }

  /** The room it has: the screen without the status and navigation bars. */
  @Suppress("DEPRECATION")
  private fun room(): Pair<Int, Int> {
    if (Build.VERSION.SDK_INT >= 30) {
      val m = windows.maximumWindowMetrics
      val i = m.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      return Pair(m.bounds.width() - i.left - i.right, m.bounds.height() - i.top - i.bottom)
    }
    val size = android.util.DisplayMetrics().also { windows.defaultDisplay.getMetrics(it) }
    return Pair(size.widthPixels, size.heightPixels - dp(24))
  }

  /** Where it stands: how far across and down (0 to 1), so it fits when the phone is turned. */
  private fun home(p: WindowManager.LayoutParams): Pair<Int, Int> {
    val (w, h) = room()
    return Pair((places.getFloat("x", 1f) * (w - p.width)).roundToInt(), (places.getFloat("y", 0.62f) * (h - p.height)).roundToInt())
  }

  private fun move(x: Int, y: Int) {
    val v = eye ?: return
    val p = at ?: return
    val (w, h) = room()
    p.x = x.coerceIn(0, maxOf(0, w - p.width))
    p.y = y.coerceIn(0, maxOf(0, h - p.height))
    try {
      windows.updateViewLayout(v, p)
      // (What it says to itself goes with it.)
      bubble?.let { b -> windows.updateViewLayout(b, beside(p, b.layoutParams as WindowManager.LayoutParams)) }
    } catch (e: Exception) {
      // (Being put away.)
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    val p = at ?: return
    // (Another size of things on the screen, too.)
    p.width = wide
    p.height = high
    hush()
    adrift = null
    val (x, y) = home(p)
    move(x, y)
    if (roused) calm.run()
  }

  // ---- what it does by itself

  /** Where it was before it began to drift. */
  private var adrift: Pair<Int, Int>? = null
  private val calling get() = eye?.let { awake && it.visibility == View.VISIBLE } ?: false

  /** Its eye closes for a while, now and then. */
  private val rest = object : Runnable {
    override fun run() {
      val v = eye ?: return
      if (v.mood == "left" || v.mood == "right") return again(1000)
      if (v.mood == "sleep") {
        v.feel("idle")
        again(40_000L + Random.nextLong(70_000))
      } else {
        v.feel("sleep")
        val now = SystemClock.elapsedRealtime()
        if (!slept && (dozed == 0L || now - dozed > 600_000)) {
          dozed = now
          mutter("sleep")
        }
        slept = true
        again(30_000L + Random.nextLong(45_000))
      }
    }
    private fun again(ms: Long) {
      main.postDelayed(this, ms)
    }
  }
  /** Since something was last touched: it has slept, it has drifted. */
  private var slept = false
  private var drifted = false
  /** When it last said so. */
  private var dozed = 0L
  /** A word now and then, when nothing happens. */
  private val bored = object : Runnable {
    override fun run() {
      val v = eye ?: return
      if (v.mood == "sleep" || bubble != null) return again(20_000)
      mutter("idle")
      again(900_000L + Random.nextLong(600_000))
    }
    private fun again(ms: Long) {
      main.postDelayed(this, ms)
    }
  }
  /** To itself: it goes on with what it does. */
  private fun mutter(what: String) {
    if (!talks || bubble != null || cues.hush()) return
    EyesSays.line(says?.optJSONObject("cues")?.optJSONArray(what))?.let { say(EyesSays.Say(it, null), soft = true) }
  }
  private val stroll = object : Runnable {
    override fun run() {
      val p = at ?: return
      val v = eye ?: return
      if (adrift != null) return
      val x = home(p).first + ((Random.nextFloat() - 0.5f) * dp(150)).roundToInt()
      val by = x.coerceIn(0, maxOf(0, room().first - p.width)) - p.x
      if (v.mood == "idle" && abs(by) >= dp(14)) glide(p.x + by, p.y, abs(by) / resources.displayMetrics.density * 30, false) { main.postDelayed(this, pause()) }
      else main.postDelayed(this, pause())
    }
  }
  private fun pause() = 14_000L + Random.nextLong(18_000)

  /** To a place; `ease`: quick at first. */
  private fun glide(x: Int, y: Int, ms: Float, ease: Boolean, then: () -> Unit) {
    val p = at ?: return
    val (x0, y0) = p.x to p.y
    val began = SystemClock.uptimeMillis()
    if (abs(x - x0) > dp(6)) eye?.feel(if (x < x0) "left" else "right")
    main.post(object : Runnable {
      override fun run() {
        if (eye == null) return
        val t = ((SystemClock.uptimeMillis() - began) / maxOf(1f, ms)).coerceAtMost(1f)
        val k = if (ease) 1 - (1 - t) * (1 - t) else t
        move(x0 + ((x - x0) * k).roundToInt(), y0 + ((y - y0) * k).roundToInt())
        if (t < 1f) main.postDelayed(this, if (ease) 16 else 33) else {
          eye?.feel("idle")
          then()
        }
      }
    })
  }

  /** Nothing touched for some minutes: slowly over the screen, now this way, now that. */
  private val drift = object : Runnable {
    private var x = 0f
    private var y = 0f
    private var way = 0.0
    private var before = 0L
    override fun run() {
      val p = at ?: return
      val v = eye ?: return
      // (Not in the middle of a stroll.)
      if (adrift == null && (v.mood == "left" || v.mood == "right")) {
        main.postDelayed(this, 1000)
        return
      }
      val now = SystemClock.uptimeMillis()
      if (adrift == null) {
        adrift = p.x to p.y
        x = p.x.toFloat()
        y = p.y.toFloat()
        way = Random.nextDouble(Math.PI * 2)
        before = now
      }
      val far = DRIFT * resources.displayMetrics.density * minOf(200L, now - before) / 1000f
      before = now
      if (v.mood != "sleep") {
        if (!drifted) {
          drifted = true
          mutter("drift")
        }
        way += (Random.nextDouble() - 0.5) * 0.1
        x += (cos(way) * far).toFloat()
        y += (sin(way) * far).toFloat()
        val (w, h) = room()
        val (mx, my) = (w - p.width).toFloat() to (h - p.height).toFloat()
        // Off the edges.
        if (x < 0 || x > mx) way = Math.PI - way
        if (y < 0 || y > my) way = -way
        x = x.coerceIn(0f, maxOf(0f, mx))
        y = y.coerceIn(0f, maxOf(0f, my))
        if (x.roundToInt() != p.x || y.roundToInt() != p.y) move(x.roundToInt(), y.roundToInt())
      }
      main.postDelayed(this, 40)
    }
  }

  /** Something was touched, or it was: awake, back in its place, and from now on by itself again. */
  private val calm: Runnable = Runnable {
    main.removeCallbacksAndMessages(null)
    slept = false
    drifted = false
    val v = eye ?: return@Runnable
    v.run(calling)
    v.feel("idle")
    // (It says what it has to say first.)
    roused = bubble != null
    if (!calling || roused) return@Runnable
    val from = adrift
    val p = at
    if (from != null && p != null) {
      val far = hypot((from.first - p.x).toFloat(), (from.second - p.y).toFloat()) / resources.displayMetrics.density
      return@Runnable glide(from.first, from.second, (far * 2.2f).coerceIn(200f, 900f), true) {
        adrift = null
        alone()
      }
    }
    alone()
  }
  private fun alone() {
    if (talks) main.postDelayed(bored, 240_000L + Random.nextLong(300_000))
    if (!motion) return
    main.postDelayed(rest, 60_000L + Random.nextLong(60_000))
    main.postDelayed(stroll, pause())
    if (drifts) main.postDelayed(drift, DRIFT_AFTER)
  }

  // ---- what it says

  private var bubble: EyesPetBubble? = null
  /** It is there because the pet was tapped: a touch shuts it. What it says by itself stays its time. */
  private var byTap = false
  private var hushed = -1000L
  private val quiet = Runnable {
    hush()
    calm.run()
  }

  /** The end of what it said to itself: it goes on resting, unless something was touched meanwhile. */
  private val done = Runnable {
    hush()
    if (roused) calm.run()
  }
  private var roused = false

  /** Beside the pet: over it, or under where there is no room; its end at the pet's. */
  private fun beside(p: WindowManager.LayoutParams, l: WindowManager.LayoutParams): WindowManager.LayoutParams {
    val w = room().first
    val over = p.y - l.height
    l.x = (if (p.x + p.width / 2 > w / 2) p.x + p.width - dp(PAD) - l.width else p.x + dp(PAD)).coerceIn(0, maxOf(0, w - l.width))
    l.y = if (over >= 0) over else p.y + p.height
    return l
  }

  /** Something fills the screen, or is about to: it shows itself for a moment, and takes no touch. */
  private fun peek(on: Boolean) {
    if (over == on) return
    over = on
    val p = at
    if (p != null) {
      val through = WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
      p.flags = if (on) p.flags or through else p.flags and through.inv()
      p.alpha = if (on) THROUGH else 1f
      move(p.x, p.y)
    }
    hide()
  }

  /** `soft`: to itself, it goes on resting; `above`: also over what fills the screen; `tap`: it was tapped. */
  private fun say(what: EyesSays.Say, soft: Boolean = false, above: Boolean = false, tap: Boolean = false) {
    val p = at ?: return
    if (held || what.text.isEmpty()) return
    hush()
    if (above) peek(true)
    if (!calling) return peek(false)
    val word = words.optString("talk").ifEmpty { "?" }
    val c = says?.optJSONObject("colors")
    val (w, h) = room()
    val most = (minOf(w - dp(24), dp(300)) - dp(28)) / resources.displayMetrics.density
    val ink = EyesWidget.parse(c?.optString("text"), 0xFF68B327.toInt())
    val b = EyesPetBubble(
      this,
      EyesArt.text(this, if (what.to == null) what.text else "${what.text} ›", 15f, ink, most.toInt(), 6, false, false, letters),
      if (!tap) null else EyesArt.text(this, word, 14f, EyesWidget.parse(c?.optString("on"), Color.WHITE), 200, 1, false, false, letters),
      c, what.text, word,
      what.to?.let { to -> { quiet.run(); open(to) } },
    ) { quiet.run(); ask() }
    b.measure(View.MeasureSpec.makeMeasureSpec(w - dp(16), View.MeasureSpec.AT_MOST), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST))
    val l = beside(p, layout(b.measuredWidth, b.measuredHeight, if (above) WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE else if (tap) WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH else 0))
    // (More solid than this, and the phone does not let a touch through to the app under it.)
    if (above) l.alpha = THROUGH
    if (tap) b.setOnTouchListener { _, e ->
      if (e.actionMasked == MotionEvent.ACTION_OUTSIDE) {
        hushed = SystemClock.uptimeMillis()
        quiet.run()
      }
      false
    }
    try {
      windows.addView(b, l)
    } catch (e: Exception) {
      return peek(false)
    }
    bubble = b
    byTap = tap
    roused = false
    if (!soft) calm.run()
    talk.postDelayed(if (soft) done else quiet, if (above) PEEK_MS else SAY_MS)
  }

  private fun hush() {
    val b = bubble ?: return
    bubble = null
    talk.removeCallbacks(quiet)
    talk.removeCallbacks(done)
    drop(b)
    peek(false)
  }

  // ---- which app is in front

  private val cues = EyesCues()
  private var front = ""
  private var place: String? = null
  private var since = 0L
  private val looking = object : Runnable {
    override fun run() {
      if (!see()) return
      talk.postDelayed(this, LOOK_MS)
    }
  }
  /** Looks while it may, and the screen is on. */
  private fun look() {
    talk.removeCallbacks(looking)
    if (eye != null && awake && aware && cues.table) talk.postDelayed(looking, 1000) else cues.see(null, clock()) { false }
  }
  internal var clock: () -> Long = System::currentTimeMillis

  /** False when the phone no longer lets it. */
  private fun see(): Boolean {
    if (!EyesPet.mayWatch(this)) return false
    val now = clock()
    // (Told a little late at times: some of it once more. The first time, from further back.)
    val last = try {
      latest(if (since == 0L) now - 3_600_000 else since - 10_000, now)
    } catch (e: Exception) {
      null
    }
    since = now
    if (last != null && last != front) {
      front = last
      place = where(last)
    }
    val c = cues.see(place, now) { c -> bubble == null && awake && !held && !panel && (calling || c.over) } ?: return true
    EyesSays.line(c.lines)?.let { say(EyesSays.Say(it, null), above = c.over) }
    return true
  }
  private fun latest(from: Long, to: Long): String? {
    val all = getSystemService(UsageStatsManager::class.java).queryEvents(from, to) ?: return null
    val e = UsageEvents.Event()
    var app: String? = null
    while (all.hasNextEvent()) {
      all.getNextEvent(e)
      // (ACTIVITY_RESUMED, as it is called from Android 10.)
      if (e.eventType == 1) app = e.packageName
    }
    return app
  }
  @Suppress("DEPRECATION")
  private fun where(app: String): String? {
    if (app == packageName) return null
    val info = try {
      packageManager.getApplicationInfo(app, 0)
    } catch (e: Exception) {
      return cues.placeOf(app, "", false)
    }
    val game = (Build.VERSION.SDK_INT >= 26 && info.category == ApplicationInfo.CATEGORY_GAME) || (info.flags and ApplicationInfo.FLAG_IS_GAME) != 0
    return cues.placeOf(app, info.loadLabel(packageManager).toString(), game)
  }

  private fun open(to: JSONObject) {
    val where = JSONObject(to.toString()).put("spaceId", says?.optString("spaceId") ?: "")
    try {
      startActivity(EyesPetPanel.page(this, where.toString()))
    } catch (e: Exception) {
      // (Not from here on this phone.)
    }
  }

  // ---- touched

  private var downX = 0f
  private var downY = 0f
  private var fromX = 0
  private var fromY = 0
  private var held = false
  private var wasAsleep = false

  /** Tapped: woken (it has an excuse); asked at once in EYES; anywhere else it says something first. */
  private fun tapped() {
    if (wasAsleep && talks) {
      calm.run()
      EyesSays.line(says?.optJSONObject("cues")?.optJSONArray("wake"))?.let { return say(EyesSays.Say(it, null), tap = true) }
    }
    if (wasAsleep || SystemClock.uptimeMillis() - hushed < 500) return calm.run()
    val what = if (EyesPet.inside(this)) null else says?.let { EyesSays.pick(it, EyesPet.ticksLeft(this)) }
    if (what != null) say(what, tap = true) else ask()
  }

  private fun touch(v: View, e: MotionEvent): Boolean {
    val p = at ?: return false
    if (e.actionMasked == MotionEvent.ACTION_OUTSIDE) {
      if (!held && (bubble == null || !byTap)) calm.run()
      return false
    }
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        main.removeCallbacksAndMessages(null)
        wasAsleep = eye?.mood == "sleep"
        if (bubble != null && byTap) {
          hushed = SystemClock.uptimeMillis()
          hush()
        }
        eye?.feel("idle")
        downX = e.rawX
        downY = e.rawY
        fromX = p.x
        fromY = p.y
        held = false
      }
      MotionEvent.ACTION_MOVE -> {
        if (!held && hypot(e.rawX - downX, e.rawY - downY) < ViewConfiguration.get(this).scaledTouchSlop) return true
        if (!held) {
          held = true
          adrift = null
          showBin()
        }
        move(fromX + (e.rawX - downX).roundToInt(), fromY + (e.rawY - downY).roundToInt())
        val over = overBin()
        if (over != (bin?.isActivated ?: false)) {
          bin?.isActivated = over
          bin?.alpha = if (over) 1f else 0.85f
          bin?.scaleX = if (over) 1.2f else 1f
          bin?.scaleY = if (over) 1.2f else 1f
          if (over) v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        }
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        val gone = held && e.actionMasked == MotionEvent.ACTION_UP && overBin()
        hideBin()
        if (gone) {
          putAway()
          return true
        }
        if (held) {
          val (w, h) = room()
          places.edit().putFloat("x", p.x / maxOf(1f, (w - p.width).toFloat())).putFloat("y", p.y / maxOf(1f, (h - p.height).toFloat())).apply()
          calm.run()
        } else {
          if (e.actionMasked == MotionEvent.ACTION_UP) v.performClick() else calm.run()
          wasAsleep = false
        }
        held = false
      }
    }
    return true
  }

  private fun ask() {
    hush()
    main.removeCallbacksAndMessages(null)
    eye?.feel("think")
    main.postDelayed(calm, 4000)
    try {
      startActivity(EyesPetPanel.intent(this))
    } catch (e: Exception) {
      calm.run()
    }
  }

  /** ✕ at the bottom of the screen: dropped there, it is put away. */
  private fun showBin() {
    if (bin != null) return
    val size = dp(BIN)
    val v = TextView(this).apply {
      text = "✕"
      textSize = 20f
      gravity = Gravity.CENTER
      setTextColor(Color.WHITE)
      alpha = 0.85f
      background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.argb(210, 40, 44, 42)); setStroke(dp(1), Color.argb(160, 255, 255, 255)) }
    }
    val p = layout(size + dp(24), size + dp(24), WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
    val (x, y) = binAt()
    p.x = x - p.width / 2
    p.y = y - p.height / 2
    val box = TextInCircle(this, v, size)
    try {
      windows.addView(box, p)
      bin = v
      binBox = box
    } catch (e: Exception) {
      bin = null
    }
  }
  private var binBox: View? = null
  private fun hideBin() {
    binBox?.let(::drop)
    binBox = null
    bin = null
  }
  private fun binAt(): Pair<Int, Int> = room().let { (w, h) -> Pair(w / 2, h - dp(60)) }
  private fun overBin(): Boolean {
    if (bin == null) return false
    val p = at ?: return false
    val (x, y) = binAt()
    return hypot((p.x + p.width / 2 - x).toFloat(), (p.y + p.height / 2 - y).toFloat()) < dp(52)
  }

  companion object {
    /** The eye is 72 by 50, with room round it for a finger. */
    const val PAD = 6
    const val W = 72 + 2 * PAD
    const val H = 50 + 2 * PAD
    const val BIN = 56
    /** Nothing touched for this long, and it drifts; so far in a second (dp). */
    const val DRIFT_AFTER = 300_000L
    const val DRIFT = 14f
    /** A bubble nobody touches. */
    const val SAY_MS = 10_000L
    /** …over what fills the screen; and how solid it is there. */
    const val PEEK_MS = 6_000L
    const val THROUGH = 0.8f
    /** How often it looks which app is in front. */
    const val LOOK_MS = 4_000L
    const val NOTE = 7301
  }
}

/** The ✕ with room to grow in. */
@SuppressLint("ViewConstructor")
private class TextInCircle(ctx: Context, v: View, size: Int) : FrameLayout(ctx) {
  init {
    clipChildren = false
    addView(v, LayoutParams(size, size, Gravity.CENTER))
  }
}

/** Where it is asked, over whatever app is open: pet.html, from the app's own files, and nothing from the network. */
class EyesPetPanel : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private var web: WebView? = null
  private var ready = false
  private var shown = false
  private val end = Runnable { finish() }
  private val pet = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {}
    override fun onServiceDisconnected(name: ComponentName?) {}
  }

  private inner class Host {
    /** The page is drawn and can be asked. */
    @JavascriptInterface
    fun ready() {
      main.post {
        ready = true
        if (shown) say("open")
      }
    }

    @JavascriptInterface
    fun close() {
      main.post { shut() }
    }

    /** Open a page of the app ('' = only the app). */
    @JavascriptInterface
    fun go(to: String) {
      main.post {
        startActivity(page(this@EyesPetPanel, to))
        shut()
      }
    }
  }

  private fun say(what: String) {
    web?.evaluateJavascript("window.__petSay && window.__petSay('$what')", null)
  }

  /** Out of sight, and ready to be asked again for a while. */
  private fun shut() {
    if (!moveTaskToBack(true)) finish()
  }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val root = FrameLayout(this)
    val v = try {
      WebView(this)
    } catch (e: Exception) {
      finish() // (The phone is updating its WebView.)
      return
    }
    web = v
    v.setBackgroundColor(Color.TRANSPARENT)
    v.overScrollMode = View.OVER_SCROLL_NEVER
    v.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      textZoom = 100
    }
    v.webViewClient = Own()
    v.addJavascriptInterface(Host(), "EyesPetHost")
    root.addView(v, FrameLayout.LayoutParams(-1, -1))
    setContentView(root)
    // Clear of the bars and the keyboard.
    ViewCompat.setOnApplyWindowInsetsListener(root) { r, insets ->
      val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      r.setPadding(i.left, i.top, i.right, i.bottom)
      WindowInsetsCompat.CONSUMED
    }
    // A tap beside the bars, or on a page that did not load.
    root.setOnClickListener { shut() }
    if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) { shut() }
    v.loadUrl(PAGE)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (ready) say("open")
  }

  override fun onStart() {
    super.onStart()
    shown = true
    main.removeCallbacks(end)
    web?.onResume()
    if (ready) say("open")
    try {
      bindService(Intent(this, EyesPetService::class.java), pet, 0)
    } catch (e: Exception) {
      // (It only hides the one on the screen.)
    }
  }

  override fun onStop() {
    super.onStop()
    shown = false
    say("shut")
    web?.onPause()
    try {
      unbindService(pet)
    } catch (e: Exception) {
      // (It was not.)
    }
    main.postDelayed(end, 120_000)
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    web?.let {
      (it.parent as? FrameLayout)?.removeView(it)
      it.destroy()
    }
    web = null
    super.onDestroy()
  }

  @Deprecated("Before Android 13")
  override fun onBackPressed() = shut()

  /** The app's own files, at the address its notes are kept under; everything else is refused. */
  private inner class Own : WebViewClient() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
      val url = request.url
      val path = url.path?.trimStart('/') ?: ""
      if (url.scheme != "http" || url.host != "tauri.localhost" || request.method != "GET" || path.split('/').any { it == ".." || it.isEmpty() }) return none(403)
      return try {
        WebResourceResponse(type(path), if (type(path).startsWith("text/") || path.endsWith(".js")) "utf-8" else null, 200, "OK", mapOf("Content-Security-Policy" to CSP, "Cache-Control" to "no-store"), assets.open("eyes/$path"))
      } catch (e: java.io.IOException) {
        none(404)
      }
    }
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = request.url.toString() != PAGE
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      finish()
      return true
    }
    private fun none(code: Int) = WebResourceResponse("text/plain", "utf-8", code, if (code == 403) "Forbidden" else "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    private fun type(path: String) = when (path.substringAfterLast('.')) {
      "html" -> "text/html"
      "js" -> "text/javascript"
      "css" -> "text/css"
      "png" -> "image/png"
      "webp" -> "image/webp"
      "svg" -> "image/svg+xml"
      "woff2" -> "font/woff2"
      "json" -> "application/json"
      else -> "application/octet-stream"
    }
  }

  companion object {
    const val PAGE = "http://tauri.localhost/pet.html"
    const val CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data: blob:; frame-src 'none'"
    /** EYES, at a page ('' = only the app). */
    fun page(ctx: Context, to: String): Intent = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply {
      if (to.isNotEmpty() && to.length < 1000) setAction("app.eyes.PET_GO").putExtra("eyesPet", to).putExtra("eyesPetKey", EyesPet.key(ctx))
    }
    fun intent(ctx: Context): Intent = Intent(ctx, EyesPetPanel::class.java).setAction("app.eyes.PET_ASK").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
  }
}
