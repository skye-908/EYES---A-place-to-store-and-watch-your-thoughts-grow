// Reminders that come when they should, also with the app closed. Run after
// `tauri android init`, scripts/android-insets.mjs and scripts/android-progress.mjs.
//
// Copies scripts/EyesReminders.kt into the generated project, adds its receiver to the
// manifest, and to MainActivity the bridge window.EyesReminders (see src/lib/reminders.ts).
//
// JavaScript bridges can be called from every frame, embedded web pages too. So this one
// takes nothing: it only makes the app ask its own page for the list.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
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

// 1. The reminders themselves.
const kt = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'EyesReminders.kt'), 'utf8');
writeFileSync(join(dirname(file), 'EyesReminders.kt'), `${pkg}\n\n${kt}`);

// 2. Android wakes them: at their time, and after a restart, an update or a change of the clock.
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('.EyesRemindersReceiver')) {
  if (!/\n\s*<\/application>/.test(manifest)) fail('Unexpected AndroidManifest.xml: no <application>.');
  manifest = manifest.replace(
    /\n\s*<\/application>/,
    `
        <receiver android:name=".EyesRemindersReceiver" android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
            </intent-filter>
        </receiver>$&`,
  );
  if (!manifest.includes('android.permission.RECEIVE_BOOT_COMPLETED'))
    manifest = manifest.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />');
  writeFileSync(manifestPath, manifest);
  console.log('Added the reminders to the manifest.');
}

// 3. The bridge.
if (src.includes('EyesRemindersBridge')) {
  console.log('MainActivity already has the reminders bridge.');
  process.exit(0);
}
const hook = 'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n';
if (!src.includes(hook)) fail('Unexpected MainActivity.kt: run scripts/android-insets.mjs and android-progress.mjs first.');
const imports = ['android.content.Intent', 'android.net.Uri', 'android.webkit.JavascriptInterface', 'android.webkit.WebView', 'org.json.JSONObject'].filter(
  (i) => !new RegExp(`^import ${i.replace(/\./g, '\\.')}\\s*$`, 'm').test(src),
);
if (imports.length) src = src.replace(/^(package [^\n]+\n)/m, `$1\n${imports.map((i) => `import ${i}`).join('\n')}\n`);
const members = `
  // EYES: reminders (see EyesReminders.kt, src/lib/reminders.ts).
  private var eyesRemindersWeb: WebView? = null

  private inner class EyesRemindersBridge {
    /** The page has a new list, or wants to know how it stands. */
    @JavascriptInterface
    fun sync() {
      runOnUiThread { eyesRemindersSync() }
    }
  }

  private fun eyesRemindersSync() {
    val web = eyesRemindersWeb ?: return
    web.evaluateJavascript("window.__eyesReminders ? window.__eyesReminders() : null") { answer ->
      val next = try {
        JSONObject(answer ?: "null")
      } catch (e: Exception) {
        null
      }
      if (next != null) {
        EyesReminders.set(applicationContext, next)
        if (next.optBoolean("settings")) {
          startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        }
        web.evaluateJavascript("window.__eyesRemindersStatus && window.__eyesRemindersStatus(\${EyesReminders.status(applicationContext)})", null)
      }
    }
  }
`;
src = src.replace(hook, `${hook}    eyesRemindersWeb = webView\n    webView.addJavascriptInterface(EyesRemindersBridge(), "EyesReminders")\n`);
const end = src.lastIndexOf('}');
src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
writeFileSync(file, src);
console.log(`Patched ${file}`);
