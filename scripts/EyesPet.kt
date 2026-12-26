import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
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
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.ByteArrayInputStream
import java.io.File
import java.util.UUID
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.random.Random
import org.json.JSONObject

// The 桌寵 over the phone's other apps (see scripts/android-pet.mjs, src/lib/phonePet.ts).
//
// EyesPetService draws it, in a process of its own (":pet") with no web page in it: small, and
// it stays when EYES is closed. A tap opens EyesPetPanel, a see-through page of the app where
// it is asked; that one is in the app's process, where the notes can be read.
// The two sides only share files (EyesPet.dir): what the app wants, the pet's picture, and
// whether it was put away on the phone.

object EyesPet {
  const val AWAY = "app.eyes.PET_AWAY"
  fun dir(ctx: Context) = File(ctx.filesDir, "eyes-pet").apply { mkdirs() }
  private fun config(ctx: Context) = File(dir(ctx), "config.json")
  fun away(ctx: Context) = File(dir(ctx), "away")
  fun sheet(ctx: Context) = File(dir(ctx), "sheet")

  fun allowed(ctx: Context): Boolean = Settings.canDrawOverlays(ctx)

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

  /** From the page: on or off, the picture when it is another one, and the words. */
  fun set(ctx: Context, next: JSONObject) {
    val had = look(ctx)
    val picture = next.optString("sheet")
    next.remove("sheet")
    if (picture.isNotEmpty()) write(sheet(ctx), Base64.decode(picture, Base64.DEFAULT)) else next.put("id", had)
    val on = next.optBoolean("on")
    if (!on) away(ctx).delete()
    write(config(ctx), next.toString().toByteArray())
    if (on && !away(ctx).exists()) start(ctx) else ctx.stopService(Intent(ctx, EyesPetService::class.java))
  }

  fun start(ctx: Context) {
    if (!allowed(ctx) || !sheet(ctx).exists()) return
    val intent = Intent(ctx, EyesPetService::class.java)
    try {
      if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
    } catch (e: Exception) {
      // Not now (the phone does not let it from the background): with the app's next start.
    }
  }

  fun status(ctx: Context): JSONObject = JSONObject().put("allowed", allowed(ctx)).put("away", away(ctx).exists()).put("id", look(ctx))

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

/** The eye: frames of 104 by 72, 8 to a row (as in src/components/PetArt.tsx). */
@SuppressLint("ViewConstructor")
class EyesPetView(ctx: Context) : View(ctx) {
  private val paint = Paint()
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

  fun use(next: Bitmap?, coarse: Boolean) {
    picture = next
    paint.isFilterBitmap = !coarse
    paint.isAntiAlias = !coarse
    invalidate()
  }

  fun feel(next: String) {
    if (next == mood && running) return
    mood = next
    left.clear()
    run(running)
  }

  /** (Nothing is drawn while the screen is off.) */
  fun run(on: Boolean) {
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
        main.postDelayed({ if (eye != null) foreground(want) }, 1500)
      }
    }
  }

  /** Put away on the phone: it stays away until it is turned on in EYES. */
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
    hide(true)
    return Binder()
  }
  override fun onRebind(intent: Intent?) = hide(true)
  override fun onUnbind(intent: Intent?): Boolean {
    hide(false)
    return true
  }
  private fun hide(yes: Boolean) {
    val v = eye ?: return
    v.visibility = if (yes) View.INVISIBLE else View.VISIBLE
    main.removeCallbacks(calm)
    calm.run()
  }

  // ---- on the screen

  private val screen = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
      awake = intent.action == Intent.ACTION_SCREEN_ON
      calm.run()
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
    val words = want.optJSONObject("words") ?: JSONObject()
    val had = eye
    val v = had ?: EyesPetView(this)
    v.still = !motion
    v.use(b, want.optBoolean("coarse"))
    v.contentDescription = words.optString("title")
    if (had == null) {
      v.setPadding(dp(PAD), dp(PAD), dp(PAD), dp(PAD))
      val p = layout(wide, high, 0)
      v.setOnTouchListener(::touch)
      // (As a screen reader presses it.)
      v.setOnClickListener { ask() }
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
      awake = getSystemService(PowerManager::class.java).isInteractive
      registerReceiver(screen, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_SCREEN_OFF) })
    }
    calm.run()
    return true
  }

  private fun remove() {
    val v = eye ?: return
    eye = null
    main.removeCallbacksAndMessages(null)
    v.run(false)
    drop(v)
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
    val (x, y) = home(p)
    move(x, y)
  }

  // ---- what it does by itself

  private val sleep = Runnable { eye?.feel("sleep") }
  private val stroll = object : Runnable {
    override fun run() {
      val p = at ?: return
      val v = eye ?: return
      if (v.mood == "sleep") return
      val x = home(p).first + ((Random.nextFloat() - 0.5f) * dp(150)).roundToInt()
      val by = x.coerceIn(0, maxOf(0, room().first - p.width)) - p.x
      if (abs(by) >= dp(14)) walk(p.x, by) else main.postDelayed(this, pause())
    }
  }
  private fun pause() = 14_000L + Random.nextLong(18_000)
  private fun walk(start: Int, by: Int) {
    val p = at ?: return
    val began = android.os.SystemClock.uptimeMillis()
    val ms = abs(by) / resources.displayMetrics.density * 30
    eye?.feel(if (by < 0) "left" else "right")
    main.post(object : Runnable {
      override fun run() {
        if (eye == null) return
        val t = ((android.os.SystemClock.uptimeMillis() - began) / ms).coerceAtMost(1f)
        move(start + (by * t).roundToInt(), p.y)
        if (t < 1f) main.postDelayed(this, 33) else {
          eye?.feel("idle")
          main.postDelayed(stroll, pause())
        }
      }
    })
  }

  /** Nothing touched it for now: awake a while, then asleep. */
  private val calm: Runnable = Runnable {
    main.removeCallbacksAndMessages(null)
    val v = eye ?: return@Runnable
    val on = awake && v.visibility == View.VISIBLE
    v.run(on)
    v.feel("idle")
    if (!on || !motion) return@Runnable
    main.postDelayed(sleep, 90_000)
    main.postDelayed(stroll, pause())
  }

  // ---- touched

  private var downX = 0f
  private var downY = 0f
  private var fromX = 0
  private var fromY = 0
  private var held = false

  private fun touch(v: View, e: MotionEvent): Boolean {
    val p = at ?: return false
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        main.removeCallbacksAndMessages(null)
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
          calm.run()
          if (e.actionMasked == MotionEvent.ACTION_UP) v.performClick()
        }
        held = false
      }
    }
    return true
  }

  private fun ask() {
    eye?.feel("think")
    main.postDelayed({ if (eye?.mood == "think") calm.run() }, 4000)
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
        val intent = Intent(this@EyesPetPanel, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (to.isNotEmpty() && to.length < 1000) intent.setAction("app.eyes.PET_GO").putExtra("eyesPet", to).putExtra("eyesPetKey", EyesPet.key(this@EyesPetPanel))
        startActivity(intent)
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
    fun intent(ctx: Context): Intent = Intent(ctx, EyesPetPanel::class.java).setAction("app.eyes.PET_ASK").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
  }
}
