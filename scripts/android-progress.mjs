// Lets the page show a progress notification (used while importing from
// Anytype). Run after `tauri android init`.
//
// Adds to the generated MainActivity a JavaScript bridge, window.EyesProgress
// (read by src/lib/nativeProgress.ts), and to the manifest the permission to
// post notifications, which Android 13+ asks the user for once.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve('src-tauri/gen/android/app/src/main');
const manifestPath = join(root, 'AndroidManifest.xml');
if (!existsSync(manifestPath)) {
  console.error(`${manifestPath} not found. Run "npx tauri android init" first.`);
  process.exit(1);
}

// 1. Permission.
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
  manifest = manifest.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
  writeFileSync(manifestPath, manifest);
  console.log('Added POST_NOTIFICATIONS to the manifest.');
}
// Reminders (稍後回來, the evening summary) at their exact time: without this,
// Android 12+ only lets the alarm go off "about then", which can be much later.
// USE_EXACT_ALARM is granted on install (Android 13+); SCHEDULE_EXACT_ALARM covers 12.
manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android.permission.USE_EXACT_ALARM')) {
  manifest = manifest.replace(
    /(<manifest[^>]*>)/,
    '$1\n    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />\n    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32" />',
  );
  writeFileSync(manifestPath, manifest);
  console.log('Added exact alarms to the manifest.');
}

// 2. Bridge in MainActivity.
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
if (!file) {
  console.error('MainActivity.kt not found in the generated Android project.');
  process.exit(1);
}
let src = readFileSync(file, 'utf8');
if (src.includes('EyesProgress')) {
  console.log('MainActivity already has the progress bridge.');
  process.exit(0);
}

const imports = [
  'android.app.NotificationChannel',
  'android.app.NotificationManager',
  'android.app.PendingIntent',
  'android.content.Intent',
  'android.content.pm.PackageManager',
  'android.os.Build',
  'android.webkit.JavascriptInterface',
  'android.webkit.WebView',
  'androidx.core.app.NotificationCompat',
].filter((i) => !new RegExp(`^import ${i.replace(/\./g, '\\.')}\\s*$`, 'm').test(src));
src = src.replace(/^(package [^\n]+\n)/m, `$1\n${imports.map((i) => `import ${i}`).join('\n')}\n`);

const members = `
  // EYES: a progress notification the page can show (see src/lib/nativeProgress.ts).
  private var eyesAskedNotify = false

  private inner class EyesProgressBridge {
    @JavascriptInterface
    fun show(title: String, text: String, percent: Int) {
      runOnUiThread { eyesNotify(title, text, percent, false) }
    }

    @JavascriptInterface
    fun done(title: String, text: String) {
      runOnUiThread { eyesNotify(title, text, 100, true) }
    }

    @JavascriptInterface
    fun cancel() {
      runOnUiThread { getSystemService(NotificationManager::class.java)?.cancel(EYES_NOTIFY_ID) }
    }
  }

  private fun eyesNotify(title: String, text: String, percent: Int, finished: Boolean) {
    val manager = getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= 33 &&
      checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
    ) {
      if (!eyesAskedNotify) {
        eyesAskedNotify = true
        requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS")) { }
      }
      return
    }
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(
        NotificationChannel(EYES_CHANNEL, "匯入進度", NotificationManager.IMPORTANCE_LOW)
      )
    }
    val open = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
    val builder = NotificationCompat.Builder(this, EYES_CHANNEL)
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(open)
      .setOnlyAlertOnce(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
    if (finished) {
      builder.setSmallIcon(resources.getIdentifier("ic_notification", "drawable", packageName).takeIf { it != 0 } ?: android.R.drawable.stat_sys_download_done).setAutoCancel(true).setOngoing(false)
    } else {
      builder.setSmallIcon(android.R.drawable.stat_sys_download).setOngoing(true)
        .setProgress(100, percent.coerceIn(0, 100), percent < 0)
    }
    manager.notify(EYES_NOTIFY_ID, builder.build())
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(EyesProgressBridge(), "EyesProgress")
  }

  companion object {
    private const val EYES_CHANNEL = "eyes_progress"
    private const val EYES_NOTIFY_ID = 7101
  }
`;

// If the insets patch already overrides onWebViewCreate, add the bridge there instead of a second override.
if (src.includes('override fun onWebViewCreate(webView: WebView) {')) {
  const withoutOverride = members.replace(/\n  override fun onWebViewCreate\(webView: WebView\) \{\n[\s\S]*?\n  \}\n/, '\n');
  src = src.replace(
    'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n',
    'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n    webView.addJavascriptInterface(EyesProgressBridge(), "EyesProgress")\n',
  );
  const end = src.lastIndexOf('}');
  src = `${src.slice(0, end).trimEnd()}\n${withoutOverride}}\n`;
} else {
  const m = src.match(/class\s+MainActivity\s*:\s*TauriActivity\(\)\s*(\{)?/m);
  if (!m) {
    console.error('Unexpected MainActivity.kt: no "class MainActivity : TauriActivity()".');
    process.exit(1);
  }
  if (m[1]) {
    const end = src.lastIndexOf('}');
    src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
  } else {
    src = src.replace(m[0], `class MainActivity : TauriActivity() {${members}}\n`);
  }
}
writeFileSync(file, src);
console.log(`Patched ${file}`);
