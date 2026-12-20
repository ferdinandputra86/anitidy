<div align="center">

<img src="build/icon.png" alt="AniTidy logo" width="112" />

# AniTidy

**Tidy your anime library for Plex in one click.**
Titles are verified against AniList, folders and episodes are renamed to Plex's naming scheme, and posters become folder icons. Every change is previewed first and can be undone.

![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-0078D4?logo=windows&logoColor=white)

<img src="docs/screenshots/home.png" alt="Home screen" width="860" />

</div>

> The screenshots use sample data with generated placeholder posters. The built app is named **AnimeRename**.

## Why

Downloaded anime arrives with names like `[Kusonime] Neng Vampir ingin Kebulan BD 1080p [B597F142]`, and Plex can't match it. The folder title is often a translation or a nickname, release tags get in the way, and a wrong year from memory makes Plex pick the wrong show. AniTidy does what you would do by hand, only faster and with a safety net:

1. Read the file and folder names to work out the real title.
2. Look the title up on AniList and score the candidates.
3. Show exactly what will change, then rename and move once you approve.
4. Download the poster, build a folder icon and register it with Windows.

## Features

- **Smart matching.** The parser strips release tags (`[Group]`, `BD`, `1080p`, `[1920x800]`, `[B597F142]`, `v2`, `END`) and extracts the episode number. Candidates are scored on title similarity, episode count vs. file count, format (TV / movie / ONA) and release year. Anything below the confidence threshold is left for you to pick.
- **Learns from your choices.** A title you pick manually (for example an Indonesian release title) is remembered as an alias, so you are never asked twice.
- **Movies too.** A film that AniList does not know falls back to Wikipedia for the year and poster.
- **Preview and Undo.** A before → after tree shows every move. Each batch is journaled, and **Undo** restores the previous state. Media files are never overwritten or deleted. Ad `.url` files go to the Recycle Bin, and only if you tick the box.
- **Poster and folder icons.** The cover source and size are shown before anything is downloaded. The app writes `poster.jpg`, builds a `folder.ico` and `desktop.ini`, and registers the icon with `SHGetSetFolderCustomSettings` so Explorer actually shows it.
- **Watch mode.** The library root is watched. A new folder is queued only after the download has finished writing.
- **Multiple library folders.** Switch between library roots from the top bar. You are not tied to one drive.
- **Resilient.** If Windows refuses to rename a folder (`EPERM`), the app creates a new folder and moves the contents instead.
- **Modern UI.** Dark-first with a light theme, bento layout, glass panels, accent colour taken from the poster, a `Ctrl+K` command palette, and reduced-motion support.

<table>
  <tr>
    <td><img src="docs/screenshots/review.png" alt="Review panel" /></td>
    <td><img src="docs/screenshots/history.png" alt="History with undo" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Review: candidates, confidence and a before → after diff</sub></td>
    <td align="center"><sub>History: one-click undo for every batch</sub></td>
  </tr>
</table>

## Plex naming

| Content | Result |
| --- | --- |
| Series | `Title (Year)\Season 01\Title - S01E01.mkv` |
| NCOP / NCED / extras | `Title (Year)\Other\` |
| Movie | `Title (Year)\Title (Year).mkv` |

Characters Windows forbids in names (such as `:`) are removed, and name collisions are detected before anything is moved. By default the English title is used unless the file name is much closer to the Romaji one. You can change this in Settings.

## Getting started

Requires Windows 10/11 and [Node.js](https://nodejs.org) LTS.

```powershell
git clone https://github.com/ferdinandputra86/anitidy.git
cd anitidy
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Electron with hot reload |
| `npm test` | Unit and integration tests (offline) |
| `npm run typecheck` | TypeScript check |
| `npm run dist` | Builds a portable `.exe` into `dist\` |
| `npx vite --config vite.preview.config.ts` | UI preview in a browser with mock data (port 5174) |

Live tests against the real AniList API are opt-in:

```powershell
$env:LIVE=1; npx vitest run tests/live.test.ts
```

## How it works

```
src/
├─ core/       pure, tested logic (no Electron, no disk)
│  ├─ parser   clean file names, find title / episode / year
│  ├─ matcher  score AniList candidates, decide confidence
│  ├─ planner  turn a match into a list of rename operations
│  └─ ignore   folders the library scan must skip
├─ main/       Electron main process
│  ├─ anilist  GraphQL search (throttled) + Wikipedia fallback
│  ├─ executor run operations, journal them, undo, EPERM fallback
│  ├─ posters  cover download, ICO builder, Windows icon registration
│  ├─ scanner  read the library root
│  ├─ watcher  chokidar with debounce and write-finish detection
│  └─ store    settings, aliases and history in userData
├─ preload/    typed contextBridge API
└─ renderer/   React + Tailwind + framer-motion UI
```

The renderer runs sandboxed with context isolation. All file and network access lives in the main process behind a small typed IPC surface.

## Privacy

The only network calls are to AniList (title search and cover), Wikipedia (film fallback only) and the cover image host. Nothing is uploaded other than the search text. Settings, aliases and undo history stay on your machine.

## Tests

`tests/core.test.ts` uses real folders from a working library as fixtures (`001-025` ranges, `12 END`, `03v2`, NCOP/NCED, a movie with `[1920x800] [B597F142]`, an Indonesian title that needs an alias) and asserts the exact Plex names. `tests/executor.test.ts` builds a temporary tree with empty files, then runs plan, apply and undo and checks that the tree is identical afterwards.

## Icon

The app and folder icons are generated from SVG by `scripts/make-icon.cjs` (`npx electron scripts/make-icon.cjs`), and the screenshots by `scripts/screenshots.cjs`.

## Not included

Merging sequels into one show as extra seasons (every AniList entry is treated as its own series), the Plex API, and non-Windows folder icons.

---

## Native build (Rust + Slint) — `native/`

A full rewrite of the app in Rust with a native [Slint](https://slint.dev) UI lives in [`native/`](native). The look and every feature are the same as the Electron version (scan, AniList matching, Plex rename plan with merge into existing folders, undo, posters and folder icons, watch mode, multiple library folders, `Ctrl+K` palette). It reads the same `%APPDATA%\AnimeRename` settings, aliases and history files.

| | Electron | Rust + Slint |
| --- | --- | --- |
| Executable | 114 MB | 10 MB |
| Idle memory (4 processes vs 1) | ~420 MB working set / ~300 MB private | ~45 MB working set / ~21 MB private |
| Folder icon registration | PowerShell script | `SHGetSetFolderCustomSettings` called directly |

```powershell
cd native
cargo test            # core, IO and real folder-icon tests
cargo build --release # native\target\release\AnimeRename.exe
```

The Slint UI replaces the blur/aurora effects with plain gradients; everything else is unchanged.

### Japanese dramas (Rust build only)

AniList has no live-action titles, so the native build can also search [TMDB](https://www.themoviedb.org). Create a free API key there and paste it in Settings; it is stored only in `%APPDATA%\AnimeRename\settings.json`. In Review choose **Otomatis** (AniList first, TMDB when the match is weak), **Anime** or **Drama**. Release names such as `S02E03` and `EP05` are recognised, and seasons go to `Season 02` and so on.

This product uses the TMDB API but is not endorsed or certified by TMDB.
