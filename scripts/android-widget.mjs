// The 任務 and 編輯紀錄 widgets. Run after `tauri android init`, scripts/android-share.mjs and
// scripts/android-reminders.mjs.
//
// Copies scripts/EyesWidget.kt and scripts/android-widget/res into the generated project,
// adds the widget to the manifest, and to MainActivity the bridge window.EyesWidget (see
// src/lib/widget.ts) and what opens the 任務 page from the widget.
//
// Like the reminders' bridge it takes nothing, as any frame could call it: it only makes the
// app ask its own page.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve('src-tauri/gen/android/app/src/main');
const manifestPath = join(root, 'AndroidManifest.xml');
if (!existsSync(manifestPath)) fail(`${manifestPath} not found. Run "npx tauri android init" first.`);
const find = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      const hit = find(p);
      if (hit) return hit;
    } else if (name === 'MainActivity.kt') return p;
  }
  return null;
};
const file = find(root);
if (!file) fail('MainActivity.kt not found in the generated Android project.');
let src = readFileSync(file, 'utf8');
const pkg = src.match(/^package [^\n]+/m)?.[0];
if (!pkg) fail('Unexpected MainActivity.kt: no package.');

// 1. The widget and its layouts.
writeFileSync(join(dirname(file), 'EyesWidget.kt'), `${pkg}\n\n${readFileSync(join(here, 'EyesWidget.kt'), 'utf8')}`);
cpSync(join(here, 'android-widget/res'), join(root, 'res'), { recursive: true });

// 2. The manifest.
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('.EyesWidgetProvider')) {
  if (!/\n\s*<\/application>/.test(manifest)) fail('Unexpected AndroidManifest.xml: no <application>.');
  manifest = manifest.replace(
    /\n\s*<\/application>/,
    `
        <receiver android:name=".EyesWidgetProvider" android:exported="false" android:label="@string/eyes_widget_name">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/eyes_widget_info" />
        </receiver>
        <receiver android:name=".EyesActivityWidgetProvider" android:exported="false" android:label="@string/eyes_widget_activity">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/eyes_widget_activity_info" />
        </receiver>
        <service android:name=".EyesWidgetService" android:exported="false" android:permission="android.permission.BIND_REMOTEVIEWS" />$&`,
  );
  writeFileSync(manifestPath, manifest);
  console.log('Added the widget to the manifest.');
}

// 3. MainActivity.
if (src.includes('EyesWidgetBridge')) {
  console.log('MainActivity already has the widget bridge.');
  process.exit(0);
}
const replace = (from, to) => {
  if (src.split(from).length !== 2) fail(`Unexpected MainActivity.kt: run the scripts for insets, progress, sharing and reminders first (${from.trim().slice(0, 60)}).`);
  src = src.replace(from, () => to);
};
replace(
  'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n',
  'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n    eyesWidgetWeb = webView\n    webView.addJavascriptInterface(EyesWidgetBridge(), "EyesWidget")\n    EyesWidget.page = java.lang.ref.WeakReference(eyesWidgetTold)\n',
);
// Both ways the activity is opened (see eyesShareStart: not a second time by a restart).
replace('if (!again) eyesShareTake(intent)', 'if (!again) {\n      eyesShareTake(intent)\n      eyesWidgetOpen(intent)\n    }');
replace('super.onNewIntent(intent)\n    eyesShareTake(intent)\n', 'super.onNewIntent(intent)\n    eyesShareTake(intent)\n    eyesWidgetOpen(intent)\n');
const members = `
  // EYES: the 任務 widget (see EyesWidget.kt, src/lib/widget.ts).
  private var eyesWidgetWeb: WebView? = null
  /** What was tapped in the widget to open the app: "tasks", "todo", "new", "newtodo" or "activity". */
  private var eyesWidgetWant = ""
  private val eyesWidgetTold: () -> Unit = { runOnUiThread { eyesWidgetSync() } }

  private inner class EyesWidgetBridge {
    /** The page's tasks changed, or it wants what was ticked in the widget. */
    @JavascriptInterface
    fun sync() {
      runOnUiThread { eyesWidgetSync() }
    }
  }

  private fun eyesWidgetOpen(intent: Intent?) {
    if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
    val want = intent.getStringExtra("eyesOpen")
    if (want !in listOf("tasks", "todo", "new", "newtodo", "activity")) return
    eyesWidgetWant = want ?: ""
    eyesWidgetSync()
  }

  private fun eyesWidgetSync() {
    val web = eyesWidgetWeb ?: return
    val want = eyesWidgetWant
    web.evaluateJavascript("window.__eyesWidget ? window.__eyesWidget(\${EyesWidget.ticks(applicationContext)}, '$want', '\${EyesArt.id(applicationContext)}') : null") { answer ->
      val next = try {
        JSONObject(answer ?: "null")
      } catch (e: Exception) {
        null
      }
      if (next != null) {
        if (eyesWidgetWant == want) eyesWidgetWant = ""
        EyesWidget.set(applicationContext, next)
        EyesWidget.pin(this, next.optString("pin"))
        web.evaluateJavascript("window.__eyesWidgetStatus && window.__eyesWidgetStatus(\${EyesWidget.status(applicationContext)})", null)
      }
    }
  }
`;
const end = src.lastIndexOf('}');
src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
writeFileSync(file, src);
console.log(`Patched ${file}`);
