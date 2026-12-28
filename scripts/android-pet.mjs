// The 桌寵 over other apps. Run after `tauri android init` and scripts/android-widget.mjs.
//
// Copies scripts/EyesPet.kt into the generated project, adds its service and panel to the
// manifest, the panel's page to the app's assets (filled by scripts/android-pet-assets.mjs
// after each web build), and to MainActivity the bridge window.EyesPet (src/lib/phonePet.ts).
//
// Like the other bridges it takes nothing, as any frame could call it.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const here = dirname(fileURLToPath(import.meta.url));
const app = resolve('src-tauri/gen/android/app');
const root = join(app, 'src/main');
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

// 1. The pet.
writeFileSync(join(dirname(file), 'EyesPet.kt'), `${pkg}\n\n${readFileSync(join(here, 'EyesPet.kt'), 'utf8')}`);

// 2. Its page's files: a folder of their own, as Tauri writes to src/main/assets itself.
const gradle = join(app, 'build.gradle.kts');
if (!existsSync(gradle)) fail(`${gradle} not found.`);
const build = readFileSync(gradle, 'utf8');
if (!build.includes('src/eyes/assets')) {
  writeFileSync(gradle, `${build.trimEnd()}\n\n// EYES: the 桌寵's page (scripts/android-pet.mjs).\nandroid {\n    sourceSets.getByName("main").assets.srcDir("src/eyes/assets")\n}\n`);
}

// 3. The manifest.
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('.EyesPetService')) {
  if (!/\n\s*<\/application>/.test(manifest)) fail('Unexpected AndroidManifest.xml: no <application>.');
  manifest = manifest.replace(
    /\n\s*<\/application>/,
    `
        <service android:name=".EyesPetService" android:exported="false" android:process=":pet" android:foregroundServiceType="specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="A small companion the user puts on the screen over other apps, tapped to search their own notes" />
        </service>
        <receiver android:name=".EyesPetReceiver" android:exported="false" android:process=":pet">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
        <activity
            android:name=".EyesPetPanel"
            android:exported="false"
            android:launchMode="singleInstance"
            android:taskAffinity="app.eyes.notes.pet"
            android:excludeFromRecents="true"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode" />$&`,
  );
  const need = ['RECEIVE_BOOT_COMPLETED', 'SYSTEM_ALERT_WINDOW', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE'].filter((p) => !manifest.includes(`"android.permission.${p}"`));
  // Which app is in front (only when the person turns that on, in the phone's own setting for
  // it), and what those with an icon on the home screen are called.
  const watch = `
    <uses-permission android:name="android.permission.PACKAGE_USAGE_STATS" xmlns:tools="http://schemas.android.com/tools" tools:ignore="ProtectedPermissions" />
    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>`;
  manifest = manifest.replace(/(<manifest[^>]*>)/, `$1${need.map((p) => `\n    <uses-permission android:name="android.permission.${p}" />`).join('')}${watch}`);
  writeFileSync(manifestPath, manifest);
  console.log('Added the 桌寵 to the manifest.');
}

// 4. MainActivity.
if (src.includes('EyesPetBridge')) {
  console.log('MainActivity already has the 桌寵 bridge.');
  process.exit(0);
}
if (/override fun onStart\b/.test(src)) fail('Unexpected MainActivity.kt: it has an onStart already.');
const replace = (from, to) => {
  if (src.split(from).length !== 2) fail(`Unexpected MainActivity.kt: run the scripts for insets, progress, sharing, reminders and the widget first (${from.trim().slice(0, 60)}).`);
  src = src.replace(from, () => to);
};
replace(
  'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n',
  'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n    eyesPetWeb = webView\n    webView.addJavascriptInterface(EyesPetBridge(), "EyesPet")\n',
);
replace('      eyesWidgetOpen(intent)\n    }', '      eyesWidgetOpen(intent)\n      eyesPetOpen(intent)\n    }');
replace('super.onNewIntent(intent)\n    eyesShareTake(intent)\n    eyesWidgetOpen(intent)\n', 'super.onNewIntent(intent)\n    eyesShareTake(intent)\n    eyesWidgetOpen(intent)\n    eyesPetOpen(intent)\n');
const members = `
  // EYES: the 桌寵 over other apps (see EyesPet.kt, src/lib/phonePet.ts).
  private var eyesPetWeb: WebView? = null
  /** The page it found, to show (JSON). */
  private var eyesPetWant = ""

  private inner class EyesPetBridge {
    /** The page changed what it wants of the pet, or asks how it is. */
    @JavascriptInterface
    fun sync() {
      runOnUiThread { eyesPetSync() }
    }

    /** Back on the home page: out of sight, not closed. */
    @JavascriptInterface
    fun leave() {
      runOnUiThread { moveTaskToBack(true) }
    }
  }

  override fun onStart() {
    super.onStart()
    EyesPet.opened(applicationContext)
  }

  private fun eyesPetOpen(intent: Intent?) {
    if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
    val to = intent.getStringExtra("eyesPet") ?: return
    if (to.length > 1000 || intent.getStringExtra("eyesPetKey") != EyesPet.key(applicationContext)) return
    eyesPetWant = to
    eyesPetSync()
  }

  private fun eyesPetSync() {
    val web = eyesPetWeb ?: return
    val want = eyesPetWant
    val status = EyesPet.status(applicationContext).put("want", want)
    // (Quoted twice: text for the page to read, not part of the script.)
    web.evaluateJavascript("window.__eyesPet ? window.__eyesPet(\${JSONObject.quote(status.toString())}) : null") { answer ->
      val next = try {
        JSONObject(answer ?: "null")
      } catch (e: Exception) {
        null
      }
      if (next != null) {
        if (eyesPetWant == want) eyesPetWant = ""
        if (next.optBoolean("ask") && !EyesPet.allowed(applicationContext)) {
          try {
            startActivity(Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.fromParts("package", packageName, null)))
          } catch (e: Exception) {
            startActivity(Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
          }
        }
        next.remove("ask")
        if (next.remove("askUsage") == true && !EyesPet.mayWatch(applicationContext)) {
          val watch = android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS
          try {
            startActivity(Intent(watch, Uri.fromParts("package", packageName, null)))
          } catch (e: Exception) {
            try {
              startActivity(Intent(watch))
            } catch (e: Exception) {
              // (A phone without that setting.)
            }
          }
        }
        EyesPet.set(applicationContext, next)
      }
    }
  }
`;
const end = src.lastIndexOf('}');
src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
writeFileSync(file, src);
console.log(`Patched ${file}`);
