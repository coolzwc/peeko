![Peeko banner](assets/peeko-banner.jpg)

# Peeko — WYSIWYG SwiftUI preview without Xcode

English · [简体中文](README.md)

Like front-end development: stand inside your existing SwiftUI project, run one command, and the preview window opens. Save a file and it refreshes.

**No Xcode.app required** — only Apple Command Line Tools. **No Swift code changes, no files added to your project.**

```bash
xcode-select --install                    # once, to install Command Line Tools

cd /path/to/your-swiftui-app              # ⭐ your existing project — no copying, no restructuring
npx peekoo attach                          # attach in place (builds the host on first run)
npx peekoo dev                             # open the preview window; save to refresh
```

`attach` auto-detects your source layout (SwiftPM `Sources/`, custom directories from Xcode projects, or loose `.swift` files) and discovers the entry view from the `@main App`'s `WindowGroup`. Config lives only in `~/.peeko/` — **your project is not touched, byte for byte**.

Starting from scratch? Use `npx peekoo init my-app` to generate a clean SwiftUI project.

## Bilingual CLI and UI

Peeko's CLI messages, errors, and preview window UI (menus / settings / status bar) support both Chinese and English. The default follows your system language: Chinese systems show Chinese, everything else shows English.

```bash
PEEKO_LANG=zh npx peekoo dev    # force Chinese
PEEKO_LANG=en npx peekoo dev    # force English
```

`PEEKO_LANG` takes precedence over the system `LANG` / `LC_ALL`. If unset, the system language is used.

## The development experience

| You do | Result |
|---|---|
| `cd existing-project && npx peekoo attach` | Attach in place: auto-detect source layout and entry view, **zero project changes** (config only in `~/.peeko/`) |
| `npx peekoo init <dir>` | Or generate a clean SwiftPM project: `Package.swift` + `Sources/<App>/`, **zero Peeko dependencies** |
| Edit & save a `.swift` file | 🟢 Hot reload in ~2–5s; window refreshes, host process stays alive |
| Introduce a syntax error | 🛑 Full error in terminal, **previous view stays on screen**, status bar turns red; auto-recovers when fixed |
| `npx peekoo verify` | Headless self-check (CI friendly): builds the dylib and loads it in the host, prints `LP_SELFTEST OK` |

**Prerequisites**: macOS 14+ · Apple Command Line Tools (`xcode-select --install`) · Node.js 18+ (for npx). No full Xcode needed.

## Why "copy it in and it just previews"

Peeko scans all `.swift` files in your project (`attach` detects source directories automatically) and does three things:

1. **Auto-discover the entry**: parses the `@main App`'s `WindowGroup { ... }` to find the root view type (e.g. `RootView`, `ContentView`). If discovery fails, it lists candidates so you can specify one with `--entry=`.
2. **No code changes**: `@main` and `#Preview` are handled at compile time (`#Preview` is stripped when building the preview module, since CLT has no macro plugin for it). Your copied sources stay untouched.
3. **Dependencies and resources**: if a third-party module is imported, `swift build` runs on your project first to resolve it; `Assets.xcassets` are compiled into the preview module too.

A generated shim injects a factory function → all sources compile into a `.dylib` → the host `dlopen`s it and renders the view. CLT only, throughout.

## Commands

```bash
npx peekoo attach                         # ⭐ attach in place to an existing project
npx peekoo attach --sources=<dir>         # specify sources manually when not in a standard location
npx peekoo attach --entry=RootView        # explicitly set the entry view if discovery fails
npx peekoo init <dir>                     # generate a clean project + build the host on first run
npx peekoo dev                            # dev: watch + hot reload
npx peekoo dev --entry=RootView           # explicitly set the entry view
npx peekoo dev --restart                  # always use the fallback (full rebuild each time)
npx peekoo dev --once                     # build the preview module once
npx peekoo sessions                       # list running preview windows
npx peekoo sessions --all                 # list preview windows across all projects
npx peekoo sessions --stop=ID             # stop a specific window
npx peekoo verify                         # headless self-check
```

> Running `npx peekoo init` with no directory inside an existing project is treated as `attach`.

In restricted sandboxes where `swift build` needs `--disable-sandbox` (now enabled by default, so usually unnecessary):

```bash
LP_BUILD_ARGS="--disable-sandbox" npx peekoo init my-app
LP_BUILD_ARGS="--disable-sandbox" npx peekoo dev
```

## State semantics (different from Xcode Previews — please note)

- ✅ `@AppStorage` **persists** — backed by UserDefaults, naturally survives hot reloads
- ❌ `@State` / `@StateObject` **reset** — a new dylib means a new type, so SwiftUI treats it as a fresh view

Put things you want to keep in `@AppStorage`; use `@State` for transient interaction state.

## Device previews: native macOS / iOS device canvas

- **macOS projects**: rendered at the real native window size, filling the window — **no scaling, no device frame**. What you see is what you get on this Mac.
- **iOS / iPad projects**: laid out at the device's real logical resolution (pt), wrapped in a device frame, and scaled to fit the window. `GeometryReader` / `.frame` see the same sizes as on a real device.
- **Auto-match**: platform is inferred from `Package.swift platforms` and `import UIKit/AppKit` in sources — macOS/unknown defaults to "native", iOS to iPhone 15 Pro.
- **Manual switch**: all device choices live in the **top menu "Preview Device"** (no content-area space taken), including "native" plus 8 MacBook/iPad/iPhone models. The active item is checkmarked; "Restore Project Default" is available. Any MacBook option means native, no scaling.
- **Variants panel**: enable it in `Cmd+,` Settings to render the same view side by side in light/dark mode (native mode places them directly side by side; device mode wraps each in a device canvas).

Settings (`Cmd+,`) also lets you switch **appearance**: regular window (default) / menu bar (lives in the status bar, click to preview).

Status bar at the bottom of the window: green = latest loaded, red = build failed (previous version kept), with successful reload count and session ID.

## How it works: views as plugins

```
⌘S → chokidar watches Sources/ → strip #Preview + generate shim
    → swiftc compiles all sources into preview_<n>.dylib → atomic rename into cached session dir
    → host polls → dlopen → @_cdecl factory → LPViewFactory → AnyView
    → replace root view → SwiftUI rebuilds body
```

- **Host and user project are fully separated**: the host is prebuilt and cached in `~/.peeko/host/<fingerprint>/`, wrapped as a standard `.app bundle` with the brand icon, so the Dock / ⌘Tab show the Peeko cat icon. No tool files in your project.
- **User project stays clean**: `attach` writes nothing; `init` generates a standard SwiftPM executable project with no Peeko dependency or config. Project config only lives in `~/.peeko/sessions/<hash>/project.json`.
- **Tiny bridge contract**: `swift/Sources/PeekoKit/LPViewFactory.swift` is just one protocol + a C symbol name; the dylib uses `-undefined dynamic_lookup` and the host `-export_dynamic`.
- **Multi-project isolation**: exchange dirs are keyed by a hash of the project's absolute path (`~/.peeko/sessions/<hash>/`), so projects don't interfere. Session marks are cleaned up automatically based on process liveness.
- **Old dylibs are never unloaded**: old views may still be referenced by SwiftUI, so they're loaded but never `dlclose`d; the latest 5 versions are kept.

Measured on Intel Mac / macOS 14.8.9 / Swift 6.0.3 / CLT only:

| Stage | Time |
|---|---|
| First host build | ~3.5 min (cached afterward, seconds) |
| Preview dylib hot reload | ~2.5–6.5s (slow on cold cache, then ~2–3s) |

Apple Silicon is usually faster.

## Troubleshooting

- **Saving does nothing**: make sure `npx peekoo dev` is running and you're editing the source directory detected by `attach` (shown in startup logs).
- **Entry discovery fails**: the terminal lists detected View types; specify one with `npx peekoo dev --entry=<TypeName>`.
- **Status bar says "missing symbol lp_make_factory"**: restart the dev server (shim generation was corrupted).
- **Preview code can't see host `internal` types**: the preview is a separate module — only `public` APIs are visible across modules.
- **`swift build` reports a sandbox error**: add `LP_BUILD_ARGS="--disable-sandbox"`.

## Package structure

```
Peeko/
├── assets/peeko-banner.jpg        # brand banner (README header)
├── package.json                   # npm package: bin + files + chokidar dep
├── bin/lp.mjs                     # CLI entry: attach / init / dev / verify
├── lib/
│   ├── i18n.mjs                   # Chinese/English dictionary (CLI messages)
│   ├── common.mjs                 # utilities / cache paths
│   ├── attach.mjs                 # ⭐ attach in place to existing projects
│   ├── layout.mjs                 # source layout detection (SwiftPM / Xcode / loose)
│   ├── project.mjs                # project config (cache only, never touches project)
│   ├── init.mjs                   # generate a clean SwiftUI project
│   ├── dev.mjs                    # dev server: discover / build / hot reload
│   ├── discover.mjs               # entry view + resource discovery
│   ├── platform.mjs               # project platform detection (auto device)
│   ├── sessions.mjs               # multi-window management
│   ├── sanitize.mjs               # strip #Preview
│   └── host.mjs                   # host build, cache & .app packaging
├── swift/                         # host SwiftPM sources (built into ~/.peeko)
│   ├── Package.swift
│   └── Sources/PeekoKit + Peeko   # device presets, device canvas & L10n.swift
├── 集成指南.md                     # integration guide (Chinese)
└── 方案梳理.md / PRD.md            # design history (Chinese)
```

## Why not Injection (the original approach)

The original plan depended on InjectionNext/SweetPad, which had three hard blockers in practice:

1. `npx @sweetpad/hotreload` **does not exist on npm** (registry 404).
2. **Injection requires Xcode**: it relies on Xcode SourceKit / DerivedData's `.xcactivitylog` / patching Xcode's internal `swift-frontend`.
3. The only Xcode-free option, **SwiftReload**, only handles `func`/`class`, **not structs or computed properties (`var body`)** — it can't support SwiftUI.

So we built a thin custom compilation layer: no syntax patching, no method swizzling — just "recompile all sources into a dylib + rebuild the view in the host". The trade-off is `@State` doesn't persist, in exchange for genuinely zero Xcode dependency.
