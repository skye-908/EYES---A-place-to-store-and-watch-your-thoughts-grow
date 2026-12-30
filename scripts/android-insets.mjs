// Lets the page know the size of Android's status and navigation bars.
// Run after `tauri android init`.
//
// The app is drawn edge to edge (forced on Android 15), so the page sits
// under the system bars, and Android's WebView reports env(safe-area-inset-*)
// as 0. This adds to the generated MainActivity a listener that passes the
// real insets, and the keyboard's height, to the page (read by src/lib/insets.ts). And the
// page can ask to be turned with the phone while the phone's own auto-rotate is off.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve('src-tauri/gen/android/app/src/main');
if (!existsSync(root)) {
  console.error(`${root} not found. Run "npx tauri android init" first.`);
  process.exit(1);
}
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
if (src.includes('EyesInsets')) {
  console.log('MainActivity already passes insets.');
  process.exit(0);
}

const imports = [
  'android.content.pm.ActivityInfo',
  'android.webkit.JavascriptInterface',
  'android.webkit.WebView',
  'androidx.core.view.ViewCompat',
  'androidx.core.view.WindowInsetsCompat',
].filter((i) => !new RegExp(`^import ${i.replace(/\./g, '\\.')}\\s*$`, 'm').test(src));
src = src.replace(/^(package [^\n]+\n)/m, `$1\n${imports.map((i) => `import ${i}`).join('\n')}\n`);

const members = `
  // EYES: pass the system bar sizes to the page (see src/lib/insets.ts).
  @Volatile private var eyesInsets: String = "0,0,0,0"

  private inner class EyesInsetsBridge {
    @JavascriptInterface
    fun get(): String = eyesInsets
  }

  // Turn with the phone even while its 自動旋轉 is off (src/lib/insets.ts: setTurns).
  private inner class EyesScreenBridge {
    @JavascriptInterface
    fun turn(on: Boolean) {
      runOnUiThread {
        requestedOrientation = if (on) ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(EyesScreenBridge(), "EyesScreen")
    webView.addJavascriptInterface(EyesInsetsBridge(), "EyesInsets")
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      // Drawn edge to edge, the WebView is not resized for the keyboard: its height goes too.
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val density = view.resources.displayMetrics.density
      val value = listOf(bars.top, bars.right, bars.bottom, bars.left, ime.bottom).joinToString(",") { (it / density).toString() }
      eyesInsets = value
      view.post { webView.evaluateJavascript("window.__eyesInsets && window.__eyesInsets('$value')", null) }
      insets
    }
    ViewCompat.requestApplyInsets(webView)
  }
`;

const classDecl = /class\s+MainActivity\s*:\s*TauriActivity\(\)\s*(\{)?/m;
const m = src.match(classDecl);
if (!m) {
  console.error('Unexpected MainActivity.kt: no "class MainActivity : TauriActivity()".');
  process.exit(1);
}
if (m[1]) {
  // Insert before the class's closing brace (the last one in the file).
  const end = src.lastIndexOf('}');
  src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
} else {
  src = src.replace(classDecl, `class MainActivity : TauriActivity() {${members}}\n`);
}
writeFileSync(file, src);
console.log(`Patched ${file}`);
