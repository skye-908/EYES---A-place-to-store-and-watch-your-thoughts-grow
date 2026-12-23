// Share to EYES: other Android apps can share text, links, pictures and files to it.
// Run after `tauri android init` and scripts/android-progress.mjs.
//
// Adds to the manifest that the app takes ACTION_SEND / ACTION_SEND_MULTIPLE, and to the
// generated MainActivity what takes them: each share is first kept in the app's own
// folder (so none is lost while the page is still loading, or if the app is closed),
// then the page fetches it through window.EyesShare (see src/lib/share.ts).
//
// JavaScript bridges can be called from every frame, embedded web pages too. So the bridge
// returns nothing: shares are only passed on with evaluateJavascript, to the app's own page.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const root = resolve('src-tauri/gen/android/app/src/main');
const manifestPath = join(root, 'AndroidManifest.xml');
if (!existsSync(manifestPath)) fail(`${manifestPath} not found. Run "npx tauri android init" first.`);

// 1. The app is offered in Android's share menu.
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android.intent.action.SEND"')) {
  if (!/android:name="\.MainActivity"[\s\S]*?<\/activity>/.test(manifest)) fail('Unexpected AndroidManifest.xml: no .MainActivity.');
  manifest = manifest.replace(
    /(android:name="\.MainActivity"[\s\S]*?)(\n\s*<\/activity>)/,
    `$1
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="*/*" />
            </intent-filter>$2`,
  );
  writeFileSync(manifestPath, manifest);
  console.log('Added sharing to the manifest.');
}

// 2. MainActivity.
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
if (src.includes('EyesShare')) {
  console.log('MainActivity already takes shares.');
  process.exit(0);
}
const hook = 'override fun onWebViewCreate(webView: WebView) {\n    super.onWebViewCreate(webView)\n';
if (!src.includes(hook)) fail('Unexpected MainActivity.kt: run scripts/android-insets.mjs and android-progress.mjs first.');

const imports = [
  'android.content.Intent',
  'android.net.Uri',
  'android.os.Bundle',
  'android.provider.OpenableColumns',
  'android.util.Base64',
  'android.webkit.JavascriptInterface',
  'android.webkit.WebView',
  'java.io.File',
  'java.io.RandomAccessFile',
  'java.util.UUID',
  'org.json.JSONArray',
  'org.json.JSONObject',
].filter((i) => !new RegExp(`^import ${i.replace(/\./g, '\\.')}\\s*$`, 'm').test(src));
src = src.replace(/^(package [^\n]+\n)/m, `$1\n${imports.map((i) => `import ${i}`).join('\n')}\n`);

const members = `
  // EYES: what other apps share to it (see scripts/android-share.mjs, src/lib/share.ts).
  private var eyesShareWeb: WebView? = null
  private var eyesShareReady = false
  private val eyesShareDir: File get() = File(filesDir, "eyes-share")
  private val eyesShareId = Regex("[0-9]+-[0-9a-f-]+")

  private inner class EyesShareBridge {
    /** The page is ready: tell it what is waiting. */
    @JavascriptInterface
    fun check() {
      eyesShareTell()
    }

    /** Send the page a piece of a file (base64), from this byte on. */
    @JavascriptInterface
    fun read(id: String, index: Int, offset: Int) {
      if (!eyesShareId.matches(id) || index < 0 || offset < 0) return
      Thread {
        val part = try {
          RandomAccessFile(File(File(eyesShareDir, id), index.toString()), "r").use { f ->
            f.seek(offset.toLong())
            val buf = ByteArray(minOf(786432L, maxOf(0L, f.length() - offset)).toInt())
            f.readFully(buf)
            "'" + Base64.encodeToString(buf, Base64.NO_WRAP) + "'"
          }
        } catch (e: Exception) {
          "null"
        }
        eyesShareRun("window.__eyesSharePart && window.__eyesSharePart('$id',$index,$offset,$part)")
      }.start()
    }

    /** The page has it. */
    @JavascriptInterface
    fun done(id: String) {
      if (eyesShareId.matches(id)) File(eyesShareDir, id).deleteRecursively()
    }
  }

  private fun eyesShareRun(js: String) {
    runOnUiThread { eyesShareWeb?.evaluateJavascript(js, null) }
  }

  private fun eyesShareTell() {
    val list = JSONArray()
    eyesShareDir.listFiles()?.filter { eyesShareId.matches(it.name) }?.sortedBy { it.name }?.forEach { dir ->
      try {
        list.put(JSONObject(File(dir, "share.json").readText()))
      } catch (e: Exception) {
        dir.deleteRecursively()
      }
    }
    if (list.length() > 0) eyesShareRun("window.__eyesShare && window.__eyesShare($list)")
  }

  private fun eyesShareStart(webView: WebView) {
    eyesShareWeb = webView
    webView.addJavascriptInterface(EyesShareBridge(), "EyesShare")
    if (eyesShareReady) return
    eyesShareReady = true
    // Android starts a closed app again with the intent it was first opened with: a share
    // that was taken then is not taken a second time.
    val again = savedStateRegistry.consumeRestoredStateForKey("eyes_share") != null
    savedStateRegistry.registerSavedStateProvider("eyes_share") { Bundle().apply { putBoolean("taken", true) } }
    if (!again) eyesShareTake(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    eyesShareTake(intent)
  }

  @Suppress("DEPRECATION")
  private fun eyesShareTake(intent: Intent?) {
    if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
    val uris: List<Uri> = try {
      when (intent.action) {
        Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
        Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.filterNotNull() ?: emptyList()
        else -> return
      }
    } catch (e: Exception) {
      emptyList()
    }
    val text = (intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: "").take(500000)
    val subject = (intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT) ?: intent.getCharSequenceExtra(Intent.EXTRA_TITLE) ?: "").toString().take(500)
    if (text.isBlank() && subject.isBlank() && uris.isEmpty()) return
    val type = intent.type ?: ""
    val at = System.currentTimeMillis()
    Thread {
      eyesShareKeep("$at-\${UUID.randomUUID()}", at, subject, text, type, uris)
      eyesShareTell()
    }.start()
  }

  /** Copy it into the app's folder: another app's files can only be read now. */
  private fun eyesShareKeep(id: String, at: Long, subject: String, text: String, type: String, uris: List<Uri>) {
    val part = File(eyesShareDir, "part-$id")
    try {
      part.mkdirs()
      val files = JSONArray()
      var skipped = 0
      for (uri in uris) {
        val target = File(part, files.length().toString())
        try {
          // Only what other apps offer: never a path, or this app's own files.
          if (uri.scheme != "content" || uri.authority?.substringAfterLast('@')?.startsWith(packageName) != false) throw SecurityException("not shared")
          var name = ""
          contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) name = c.getString(0)
          }
          contentResolver.openInputStream(uri)!!.use { input ->
            target.outputStream().use { out ->
              val buf = ByteArray(65536)
              var total = 0L
              while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > 104857600L) throw IllegalStateException("too big")
                out.write(buf, 0, n)
              }
            }
          }
          val mime = contentResolver.getType(uri) ?: if (type.contains('*')) "" else type
          files.put(JSONObject().put("name", name).put("mime", mime).put("size", target.length()))
        } catch (e: Exception) {
          target.delete()
          skipped++
        }
      }
      File(part, "share.json").writeText(
        JSONObject().put("id", id).put("at", at).put("subject", subject).put("text", text).put("files", files).put("skipped", skipped).toString()
      )
      part.renameTo(File(eyesShareDir, id))
    } catch (e: Exception) {
      part.deleteRecursively()
    }
  }
`;
src = src.replace(hook, `${hook}    eyesShareStart(webView)\n`);
const end = src.lastIndexOf('}');
src = `${src.slice(0, end).trimEnd()}\n${members}}\n`;
writeFileSync(file, src);
console.log(`Patched ${file}`);
