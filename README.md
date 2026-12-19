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
| **Block editor** | Text, H1–H3, bullet / numbered / to-do lists, toggles (nested by indent), quotes, callouts, code, dividers, object link cards, inline sets. `/` menu, `@` mentions, Markdown shortcuts (`# `, `- `, `1. `, `[] `, `> `, ```` ``` ````, `---`), drag-to-reorder, Tab indent, inline bold / italic / underline / strike / code / links, multi-line paste |
| **Types & relations** | Built-in and custom types with layouts and recommended relations; 10 relation formats (text, number, date, checkbox, select, tag, URL, email, phone, object); coloured options; per-object extra relations; featured relations under the title |
| **Sets & collections** | Sets query objects by type; collections hold a hand-picked ordered list. Views: **table, list, gallery, kanban** with filters, sorts, visible fields, kanban grouping and drag between columns |
| **Templates** | Save any object as a template; a type's default template fills new objects |
| **Navigation** | Sidebar with configurable widgets (favourites, recent, sets, collections, a type, an object tree), search palette (`Ctrl K`) that also creates objects, backlinks, breadcrumbs, back / forward |
| **Graph** | Force-directed graph of all links: pan, zoom, pinch, drag, focus neighbours |
| **Spaces** | Several independent spaces, each with its own types, relations and widgets |
| **Offline & data** | Local IndexedDB storage, persistent-storage request, JSON backup export / import with last-writer-wins merge and deletion tombstones, Markdown export |
| **Platforms** | Windows (MSI / NSIS installer) and Android (APK) via Tauri 2; also runs as an installable offline web app |
| **UI** | Traditional Chinese interface, light / dark / system theme, responsive layout with a phone bottom bar, drawer sidebar, bottom-sheet relations panel and keyboard toolbar |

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

For a release APK / AAB, set up signing as described in the
[Tauri Android signing guide](https://v2.tauri.app/distribute/sign/android/) and build
without `--debug`.

### CI

`.github/workflows/build.yml` runs the tests, then builds the Windows installers and an
Android debug APK, and uploads them as workflow artifacts.

## Moving data between devices

Settings → **匯出全部** (export everything) writes a JSON backup. On the other device,
Settings → **匯入並合併…** (import and merge) reads it. Do the same in the other
direction to bring both devices up to date. Transfer the file however you like
(USB, a cloud-drive folder, e-mail).

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl K` | Search / create |
| `Ctrl N` | New page |
| `Ctrl \` | Toggle sidebar |
| `/` | Block menu |
| `@` | Mention an object |
| `Ctrl B` / `I` / `U` | Bold / italic / underline |
| `Ctrl Shift S` | Strikethrough |
| `Ctrl E` | Inline code |
| `Tab` / `Shift Tab` | Indent / outdent |

## Not yet included

* Automatic device-to-device sync (backups merge manually for now; the data model —
  per-record timestamps and tombstones — is ready for a sync layer).
* Encryption at rest, sharing / collaboration, file and image blocks, tables inside
  pages, calendar view, multiple-block selection.
