# EYES — A place to store and watch your thoughts grow

EYES is an **offline-first, object-based** notes and knowledge app for **Windows and Android**.
Everything is an object (pages, notes, tasks, people, bookmarks, sets, collections).
Objects have **types** and **relations** (properties), link to each other, and can be
organised in database-style views and an interactive graph.

All data lives on your device. There is no account, no server and no network
requirement. Backups can be exported and **merged** between devices.

## Features

| Area | What you get |
| --- | --- |
| **Objects** | Pages, notes (no title), tasks (checkbox title), people (round avatar), bookmarks; emoji icons, gradient / image covers, descriptions, favourites, duplicate, trash & restore, permanent delete |
| **Block editor** | Text, H1–H3, bullet / numbered / to-do lists, toggles (nested by indent), quotes, callouts, code, dividers, object link cards, **tables**, **2–5 column layouts** (resizable, stacked on phones), **images / video / audio / file attachments** (stored in the vault, carried in backups; paste or drop files), **LaTeX** (KaTeX, bundled for offline use), **Mermaid diagrams**, web embeds (YouTube, Spotify, Figma, maps… shown when online), bookmarks, table of contents, text / background colours and alignment per block and per selection, inline sets and collections (full views, filters and sorts inside the page, on phones too; `/新內嵌收藏集` creates one in place; each inline block can keep **its own views and filters** apart from its source). `/` menu, `@` mentions, Markdown shortcuts (`# `, `- `, `1. `, `[] `, `> `, ```` ``` ````, `---`), drag-to-reorder, Tab indent, inline bold / italic / underline / strike / code / links, multi-line paste |
| **Maps** | An object type of its own (地圖): an overhead map drawn cell by cell in the ASCII-dungeon way, on the computer and on the phone (brush, box, fill, undo / redo, zoom, any width and height from 4 to 128). A cell held down is dragged elsewhere, several are selected and moved, erased or merged into one object. NPCs, items and descriptions say a few words and can open a page, objects (of any number of cells) only speak; exits lead to a cell of another map, both ways or one way, and a collapse drops one to the map below. **Walk** through the maps as `@` (by tapping, the arrow keys, or direction keys on a touch screen), breaking what can be broken until the walk ends, see how they join in the **overview**, mark what is to be changed, copy a map as another version. Merges row by row and point by point when synced; exports as a text picture |
| **全域編輯** | Select a word → 全域編輯 (the bar over it, the block's menu on phones, Ctrl+F2 or Ctrl+Shift+L): every one of them on the page changes as the new one is typed; 取消 puts them back. The page's title only if asked. Not in the names of other pages, formulas or bookmarks. Words of letters match whole ones (`src/lib/pageWords.ts`) |
| **變色文字** | A set or collection has words with a colour (檢視設定 › 變色文字, its ⋯ menu, or a word selected in any of its pages). In it and the pages it holds they are drawn in that colour as they are written; the text is not changed. Kept in the object as `wordColors`, merged word by word |
| **Smart fill** | On pages made from the same template (or of the same type), typing under a heading suggests lines that the other pages have there and this page does not yet — e.g. `>預設` under 互動地點1. Tab or tap to fill, Esc to skip; switch off in Settings → 編輯 |
| **Types & relations** | Built-in and custom types with layouts and recommended relations; 10 relation formats (text, number, date, checkbox, select, tag, URL, email, phone, object); coloured options; per-object extra relations; a relation can be duplicated (its format, options and range, not the values) next to the original; featured relations under the title |
| **Sets & collections** | Sets query objects by type; collections hold a hand-picked ordered list. Views: **table, list, gallery, kanban** with filters, sorts, visible fields, kanban grouping and drag between columns |
| **Templates** | Save any object as a template; a type's default template fills new objects |
| **Navigation** | Sidebar with configurable widgets (favourites, recent, sets, collections, a type, an object tree), search palette (`Ctrl K`) that also creates objects, backlinks, the pages gone through (top bar, computer), back / forward |
| **Tabs** | Open pages in tabs: Ctrl/⌘-click or middle-click on desktop, long-press → 在新分頁開啟 on phones. The tab button in the top bar opens a right-hand drawer to switch instantly; tabs are put in order by dragging them (hold first with a finger); each tab keeps its scroll position, and tabs are restored on restart: 首頁 opens in a tab of its own, the page that was open keeps its tab. Words typed right before the app is closed or loaded again are kept too (`src/db/unwritten.ts`) |
| **Graph** | Force-directed graph of all links: pan, zoom, pinch, drag, focus neighbours |
| **Spaces** | Several independent spaces, each with its own types, relations and widgets |
| **Import from Anytype** | 設定 › 匯入與匯出: reads an Any-Block **JSON** export (.zip or its .json files) into its own space on this device — pages, blocks (marks, mentions, colours, tables, columns, files, LaTeX, Mermaid, embeds, bookmarks), types, relations and options, relation blocks (fields shown in the page body), sets and collections with their views, each inline set's own views and filters, the sidebar widgets and each type's default template. Ids follow Anytype's, so importing a newer export updates the same objects. A preview lists what could not be matched exactly (calendar views, "or" filters, relative dates…) |
| **Import from Notion** | 設定 › 匯入與匯出: reads a Notion export (.zip, HTML or Markdown & CSV) into its own space. Each database becomes a type with a set, each page keeps its tree, blocks, properties, pictures and files, and the top-level pages become the sidebar (the export says nothing of Notion's own sidebar). HTML keeps the most: property types, colours, toggles. Other views, filters and live formulas are not in the export. Importing a newer one updates the same pages and keeps what was changed in EYES (`src/lib/notion.ts`, `src/db/notionImport.ts`) |
| **Import from 純純寫作** | 設定 › 匯入與匯出: a `.pwb` backup becomes one page, 純純寫作, with books, volumes and documents as a tree under it and in the sidebar |
| **Export to Anytype / Notion** | 設定 › 匯入與匯出: the current space as one .zip, with or without files. Anytype: Any-Block JSON with types, properties, sets, views and templates (`src/lib/anytypeExport.ts`). Notion: Markdown pages in folders and a CSV for each type with properties; relations become text (`src/lib/notionExport.ts`). What could not go over as it is gets listed after the export |
| **快速記錄** | Windows: `Ctrl Shift E` in any program opens a small window (`quick.html`, `src-tauri/src/quick.rs`); what is written there becomes a page listed in 已分享項目. The shortcut can be changed in 設定 › 快速記錄, as can whether EYES stays by the clock when its window is closed |
| **On its side** | Wider than 720 px (a phone on its side, a tablet) the app is laid out as on a computer, tabs along the top, with the bar for writing over the keyboard. It turns with the phone's own auto-rotate; 設定 › 一律跟著手機旋轉 (Android app) has it turn even with that off |
| **Entries from a PDF** | A document of many entries in one format (a heading, then 「歲數:14」, 「簡介:」…) becomes pages made from a template, in the set or collection it is imported from (⌄ beside 新增 → 從 PDF 匯入條目…): the fields are matched to the template's headings, 「年齡：」 lines and properties by name, shown with a preview and changed before importing (`src/lib/pdfEntries.ts`, `src/lib/fillTemplate.ts`). Text PDFs only, not scans |
| **Animations** | 設定 › 外觀 › 介面風格: 俐落流暢 (a card grows into its page, lists arrive in turn, sorted rows move to their places) 終端機 (pages scanned in line by line) or 未來科技 (`hud`: in through the eye of the loading screen, a slanted blade of light changes the page, windows open from a line with their corners locked, page names are decoded). Menus, dialogs, drawers and panels leave the way they came, what folds moves the rest with it, and a new theme spreads over the screen. The styles are in `src/styles/motion.css`, what CSS cannot do in `src/components/motion.tsx`. 介面動畫 off, or the system asking for reduced motion, stops them. From the title screen each goes in its own way (`launch`). Only what is on the screen is moved, and a long set comes a screenful first (`arrive`, `useGradual`); `tests/styles.test.ts` keeps out the two kinds of rule that style the whole page anew. |
| **Pages in the chosen style** | The same three styles draw the home page, 任務, 繼續編輯 and the page being written (`src/styles/writing.css`): 終端機 has `#` headings, `>` quotes, `[x]` boxes and framed sections, 未來科技 cut corners and slanted marks, 俐落流暢 the page as it is. The caret is drawn over the browser's own (`src/components/writingCaret.ts`: gliding, a block, an aiming mark), which is seen wherever its place cannot be told. Only the look: nothing is added to the text, 標題背景板 / 標題文字底色 still turn those parts off, and with 介面動畫 off the look stays without the moves. |
| **桌寵 on the desktop** | Windows: 設定 › 桌寵 › 常駐在桌面 puts it in a small see-through window over the others (`src-tauri/src/desk_pet.rs`, `pet.html`, `src/components/DeskPet.tsx`). It is dragged and asked there, and what it finds opens in the app. A click outside EYES has it say something first, picked by `src/lib/petSays.ts` (a daily task not done yet, a 稍後回來, the greeting, something shared), as does unlocking the screen; after 5 minutes without input it drifts over the screen, then goes back (閒置時浮游 turns that off). It hides while a window fills its screen. While it is out, closing the main window only hides it; 結束 EYES is in its right-click menu |
| **桌寵 over the phone's apps** | Android: 設定 › 桌寵 › 常駐在手機畫面上 puts it over the home screen and other apps (needs the phone's 「顯示在其他應用程式上層」 permission, and has a permanent notification). It is drawn natively in a process of its own (`scripts/EyesPet.kt`), dragged anywhere, put away on the ✕ at the bottom until EYES is opened again; a tap outside EYES, unlocking the phone and sharing to EYES have it say something in a bubble (`EyesSays`, the same picks as `src/lib/petSays.ts`); left alone it rests, strolls and drifts (閒置時浮游 turns the last off). It hides while an app fills the screen, without the status bar. 詢問 EYE-WIT in the bubble opens the panel of `pet.html` in place (`src/components/PhonePet.tsx`), what it finds opens in the app |
| **桌寵 speaks by itself** | What it says by itself stays its time (10 s) whatever is touched, with nothing to press; the bubble a tap on it opens has 詢問 EYE-WIT, and a touch elsewhere shuts it. The table of when and what is `src/lib/petCues.ts`: which apps are social media, games, maps… and the lines for opening one or staying in it (`Watcher`), and for sleeping, being poked, drifting, idling and a ticked task. In EYES it is followed by `src/components/PetCues.tsx`, on Windows by `DeskPet.tsx` (`desk_pet_front`: the program in front and its window's title, for sites in a browser), on Android by `EyesCues` in `scripts/EyesPet.kt` with the app closed. Seeing other apps is off until 設定 › 桌寵 › 依正在用的 App 說話 is turned on (Android: 「使用情況存取權」); only the app in front is looked at, nothing is kept or sent. Apps it does not know can be put in a category there (App 分類). Lines wait while an app fills the screen, except for games: those are said over it for 6 seconds, letting touches through. 自己說話 turns it all off |
| **Back** | Stays in the tab: its own pages first; where the tab began, up a level (the collection it was opened from or is in, else a page that links to it, else home; `src/lib/parent.ts`) |
| **Tasks** | Daily tasks (open again every day, on the weekdays chosen, with a streak) and to-dos (done once, by category, with subtasks: the checkboxes on their pages), each a tab of the Tasks page, and on the home page; reminders for each |
| **Widget** | Android: today's daily tasks and the to-dos on the phone's home screen, ticked there also with the app closed and a 編輯紀錄 calendar (`scripts/EyesWidget.kt`), in the app's own font and pixel icons (`src/lib/widgetArt.ts`) |
| **Companion** | A small pet over the pages (draggable; off in Settings) that answers where something is, whether it was written about, what a page is linked to and how two pages are related, and how many there are of something (by type, property, option, time; averages of numbers, words; `src/lib/stats.ts`), each result a jump to the page or block. It only reads this device's data (`src/lib/ask.ts`) |
| **Reminders** | Android: scheduled by the app itself, kept over restarts and updates (`scripts/EyesReminders.kt`); on a computer they come while EYES is open |
| **Share to EYES** | Android: share text, links, pictures and files from any app; each becomes a page, listed in the home page's 已分享項目 tool until it is taken off (`scripts/android-share.mjs`) |
| **Offline & data** | Local IndexedDB storage, persistent-storage request, JSON backup export / import with field- and view-level merge and deletion tombstones, Markdown export |
| **Platforms** | Windows (MSI / NSIS installer) and Android (APK) via Tauri 2; also runs as an installable offline web app |
| **UI** | Traditional Chinese interface, five colour themes (白天世界, EYES終端, 故障訊號, 隨機變數, 漠視; `src/lib/themes.ts`) or the system's, LXGW WenKai Mono TC or the system font, responsive layout with a phone bottom bar, drawer sidebar, bottom-sheet relations panel and keyboard toolbar |

## How it is built

```
src/
  db/          schema, IndexedDB (Dexie), seed data, write operations, backup & merge
  lib/         query engine (filters / sorts / groups / search), sanitizer, ids, platform bridge
  state/       hash router (Android back button works), UI store, live space data
  components/  sidebar, object page, block editor, set views, relations, library, graph, settings
src-tauri/     Tauri 2 shell (Windows + Android), native save / open dialogs
tests/         unit tests (Vitest)
e2e/           end-to-end tests on a desktop and an Android-sized viewport (Playwright)
```

* **Offline first:** every write goes straight into the local database; the UI reads it
  through live queries, so there is no loading or sync state to wait for.
* **Merge-friendly records:** each record carries `updatedAt`, and deletes leave a
  content-free tombstone. Importing a backup keeps the newer copy of every record,
  so importing the same file twice, or an older file, never loses newer edits.
  Objects merge field by field: each object keeps a clock per field, per relation
  value and per set view (filters, sorts, columns, grouping), so a filter changed on
  the computer and a title changed on the phone both survive (`src/lib/merge.ts`).
* **Safe rich text:** inline formatting is stored as a small allow-listed HTML subset
  and sanitised on every save.

## Develop

Requirements: Node 22+, Rust (stable). For Windows builds: Windows with the
WebView2 runtime (preinstalled on Windows 10/11) and the MSVC build tools. For
Android: Android Studio / SDK, NDK, Java 17, and the Rust Android targets — see
the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
```

```bash
npm run dev          # web version at http://localhost:1420
```

```bash
npm test             # unit tests
```

```bash
npm run test:e2e     # end-to-end tests (desktop + Android viewport)
```

### Windows app

```bash
npx tauri dev        # run the desktop app with hot reload
```

```bash
npx tauri build      # installers in src-tauri/target/release/bundle/{msi,nsis}
```

### Android app

```bash
npx tauri android init                 # once: generates src-tauri/gen/android
```

```bash
npx tauri android dev                  # run on a connected phone or emulator
```

```bash
npx tauri android build --apk --debug  # installable debug APK
```

For a signed release APK, see **Android release signing** below.

### Android release signing

A release APK must be signed with your own key. Every future update must be signed
with the **same** key, so create it once and keep a backup (if it is lost, phones
cannot update the app; they would have to uninstall it, which deletes its data unless
you exported a backup first).

1. Create the key. `keytool` comes with any Java JDK and with Android Studio
   (Windows: `C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe`).
   Choose a strong password; use the same one when asked twice.

   ```bash
   keytool -genkeypair -v -keystore eyes-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias eyes
   ```

2. Turn the file into text for GitHub.

   Windows (PowerShell):

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("eyes-release.jks")) | Set-Clipboard
   ```

   macOS / Linux:

   ```bash
   base64 -w0 eyes-release.jks
   ```

3. In the GitHub repository: **Settings → Secrets and variables → Actions → New
   repository secret**, add:

   | Name | Value |
   | --- | --- |
   | `ANDROID_KEY_BASE64` | the text from step 2 |
   | `ANDROID_KEY_ALIAS` | `eyes` (the `-alias` from step 1) |
   | `ANDROID_KEY_PASSWORD` | the password from step 1 |

4. Run the **Build** workflow (Actions → Build → Run workflow).
   The `eyes-android-release` artifact contains `EYES-<version>-arm64.apk`: signed,
   optimised, and for 64-bit ARM phones (practically every Android phone from 2017
   on). Without the secrets, CI builds a debug APK instead and says so in a notice.

To publish an update, raise `version` in both `package.json` and
`src-tauri/tauri.conf.json` (for example `0.1.0` → `0.2.0`); Android only installs
an update whose version is higher. Installing a release APK over the earlier
**debug** build is not possible (different key): uninstall the debug app first,
after exporting a backup from Settings.

To sign locally instead of in CI, set the same three variables in your shell and run
`npx tauri android init`, `node scripts/android-signing.mjs`, then
`npx tauri android build --apk --target aarch64`.

### Updates inside the Windows app

Settings → 更新 checks this repository's releases and installs a newer Windows build. Each
release made with **windows** and **publish** checked has a `latest.json` for it.

1. Make a key pair once, on your own computer, and keep a backup of the private key and its
   password: without them, installed copies can never be updated again.

   ```
   npx @tauri-apps/cli signer generate -w eyes-update.key
   ```

2. Add the repository secrets `TAURI_SIGNING_PRIVATE_KEY` (the content of
   `eyes-update.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Put the content of `eyes-update.key.pub` (it is public) in
   `src-tauri/tauri.windows.conf.json` → `plugins.updater.pubkey`.
4. In EYES, Settings → 更新, save a fine-grained GitHub token that can only read this
   repository's contents. It is kept in Windows' Credential Manager.

### CI

`.github/workflows/build.yml` runs the tests, then builds an Android APK (signed release
when the signing secrets are set, otherwise debug) and uploads it as a workflow artifact.
The Windows installers are built only when the workflow is run with **windows** checked,
because Windows minutes count double.

To publish a downloadable release, push a `v*` tag (for example `v0.2.0`) or run the
workflow with **publish** checked. The signed APK (and the Windows installers, if
built) are then attached to a GitHub release, so they can be downloaded from the Releases page, on the
phone too. Without the signing secrets, the APK is signed with a temporary preview key
(file name ending in `-preview.apk`, release marked as pre-release): a later APK signed
with your own key cannot update it, so export a backup, uninstall, install, and import.

## Moving data between devices

Settings → 匯入與匯出 → **匯出全部** (export everything) writes a JSON backup. On the other device,
the same page's **匯入並合併…** (import and merge) reads it. Do the same in the other
direction to bring both devices up to date. Transfer the file however you like
(USB, a cloud-drive folder, e-mail).

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl K` | Search / create |
| `Ctrl J` | Ask the companion |
| `Ctrl N` | New page |
| `Ctrl Shift E` | Quick note, in any program (Windows app; can be changed) |
| `Ctrl \` | Toggle sidebar |
| `F11` | Full screen and back (Windows app) |
| `Ctrl +` / `-` / `0`, `Ctrl` wheel | Zoom in / out / back to 100% (Windows app) |
| `Ctrl Shift PageUp` / `PageDown` | Move the open tab |
| `/` | Block menu |
| `@` | Mention an object |
| `Ctrl B` / `I` / `U` | Bold / italic / underline |
| `Ctrl Shift S` | Strikethrough |
| `Ctrl E` | Inline code |
| `Tab` / `Shift Tab` | Indent / outdent |

## Not yet included

* Automatic device-to-device sync (backups merge manually for now; the data model —
  per-record timestamps and tombstones — is ready for a sync layer).
* Encryption at rest, sharing / collaboration, calendar view, multiple-block selection.
