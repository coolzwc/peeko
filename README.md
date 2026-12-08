![Peeko 品牌图](assets/peeko-banner.jpg)

# Peeko —— 不装 Xcode 的 SwiftUI 所见即所得预览

[English](README.en.md) · 简体中文

像前端一样：站在你已有的 SwiftUI 项目里执行一条命令，预览窗口就开；保存即刷新。

**不需要 Xcode.app**，只要 Apple Command Line Tools；**不用改一行 Swift 代码，项目里不落任何文件**。

```bash
xcode-select --install                    # 只需一次，装命令行工具

cd /path/to/your-swiftui-app              # ⭐ 你已有的项目，不用复制、不用改结构
npx peekoo attach                          # 就地接入（首次会编译宿主）
npx peekoo dev                             # 打开预览窗口，保存即刷新
```

`attach` 自动扫描源码布局（SwiftPM `Sources/`、Xcode 项目的自定义目录、散装 `.swift` 都支持），从 `@main App` 的 `WindowGroup` 自动识别入口视图。配置只写在 `~/.peeko/`，**你的项目一个字节都不动**。

想从零开始也可以用 `npx peekoo init my-app`，生成一个干净的 SwiftUI 工程。

## 界面与命令行支持中英文

Peeko 的 CLI 提示、错误信息和预览窗口界面（菜单 / 设置 / 状态条）都支持中英文，默认跟随系统语言：中文环境显示中文，其余显示英文。

```bash
PEEKO_LANG=zh npx peekoo dev    # 强制中文
PEEKO_LANG=en npx peekoo dev    # 强制英文
```

`PEEKO_LANG` 优先级高于系统 `LANG` / `LC_ALL`；未设置时按系统语言自动判断。

## 你要的开发体验

| 你做的事 | 结果 |
|---|---|
| `cd 已有项目 && npx peekoo attach` | 就地接入：自动发现源码布局与入口视图，**项目零改动**（配置只在 `~/.peeko/`） |
| `npx peekoo init <目录>` | 也可从零生成干净 SwiftPM 工程：`Package.swift` + `Sources/<App>/`，**零 Peeko 依赖** |
| 改 `.swift` 保存 | 🟢 热替换，约 2~5 秒，窗口自动刷新，宿主进程不重启 |
| 写错语法 | 🛑 终端完整报错，**窗口保留上一版**，状态条变红；改对后自动回弹 |
| `npx peekoo verify` | 无界面自检（CI 可用）：编 dylib + 宿主加载，输出 `LP_SELFTEST OK` |

**前置**：macOS 14+ · Apple Command Line Tools（`xcode-select --install`）· Node.js 18+（npx 用）。不需要完整 Xcode。

## 为什么"复制进去就能预览"

工具扫描你的项目下全部 `.swift`（`attach` 会自动探测源码目录），做三件事：

1. **自动发现入口**：解析 `@main App` 的 `WindowGroup { ... }`，找到根视图类型（如 `RootView`、`ContentView`）。发现不了会给出候选让你用 `--entry=` 指定。
2. **无需改代码**：`@main`、`#Preview` 都会由工具在编译期自动处理（`#Preview` 在编译预览模块时剥离，因为无 Xcode 的 CLT 里没有它的宏插件）。你复制进来的源码原样不动。
3. **依赖与资源**：`import` 了第三方模块时会先 `swift build` 用户工程解析依赖；`Assets.xcassets` 会被一起编进预览模块。

生成 shim 注入工厂函数 → 把全部源码编成 `.dylib` → 宿主 `dlopen` 拿到视图渲染。全程只用 CLT。

## 命令

```bash
npx peekoo attach                         # ⭐ 在已有项目里就地接入（项目零改动）
npx peekoo attach --sources=<目录>        # 源码不在标准位置时手动指定
npx peekoo attach --entry=RootView        # 入口发现失败时显式指定
npx peekoo init <目录>                    # 从零生成干净工程 + 首次编译宿主
npx peekoo dev                            # 开发：监听 + 热替换
npx peekoo dev --entry=RootView           # 自动发现失败时显式指定入口
npx peekoo dev --restart                  # 只用兜底档（每次都全量重编）
npx peekoo dev --once                     # 只编一次预览模块
npx peekoo sessions                       # 列出所有运行中的预览窗口
npx peekoo sessions --all                 # 列出所有项目的预览窗口
npx peekoo sessions --stop=ID             # 关闭某个窗口
npx peekoo verify                         # 无界面自检
```

> 在已有项目里直接 `npx peekoo init`（不带目录参数）也会自动识别为 `attach`。

受限沙盒环境需要在 `swift build` 加 `--disable-sandbox` 时（当前版本已默认带上，一般无需手动设置）：

```bash
LP_BUILD_ARGS="--disable-sandbox" npx peekoo init my-app
LP_BUILD_ARGS="--disable-sandbox" npx peekoo dev
```

## 状态口径（和 Xcode 预览不同，务必知道）

- ✅ `@AppStorage` **保留** —— 走 UserDefaults，跨热替换天然不丢
- ❌ `@State` / `@StateObject` **重置** —— 新 dylib 里是另一个类型，SwiftUI 视为新视图

想记住的东西放 `@AppStorage`，临时交互状态放 `@State` 就行。

## 设备预览：macOS 原生 / iOS 设备画布

- **macOS 项目**：直接按本机真实窗口渲染，视图铺满窗口、**不缩放、不套设备外框**——所见即本机运行效果。
- **iOS / iPad 项目**：按设备真实逻辑分辨率（pt）布局，外面套设备外框并等比缩放到窗口内，`GeometryReader` / `.frame` 拿到的尺寸跟真机一致。
- **自动匹配**：从 `Package.swift platforms` 与源码 `import UIKit/AppKit` 推断平台——macOS/未知默认「本机原生」，iOS 默认 iPhone 15 Pro。
- **手动切换**：所有设备选择都在**顶部菜单栏「预览设备」**里（不占内容区），含「本机原生」和 MacBook/iPad/iPhone 共 8 款，选中项打勾，可「恢复为项目自动匹配」。选任意 MacBook 等同于原生不缩放。
- **多变体面板**：`Cmd+,` 打开设置开启后，同一视图在浅色/深色并排渲染（原生模式直接并排，设备模式套设备画布）

`Cmd+,` 设置里还能切**形态**：普通窗口（默认）／ 菜单栏（常驻状态栏，点开即预览）。

窗口底部状态条：绿 = 已加载最新版，红 = 编译失败（保留上一版），并显示成功热更次数与会话 ID。

## 工作原理：视图即插件

```
⌘S → chokidar 监听 Sources/ → 清洗 #Preview + 生成 shim
    → swiftc 把全部源码编成 preview_<n>.dylib → 原子 rename 到缓存会话目录
    → 宿主轮询发现 → dlopen → @_cdecl 工厂 → LPViewFactory → AnyView
    → 替换根视图 → SwiftUI 重建 body
```

- **宿主与用户工程彻底分离**：宿主预编译并缓存在 `~/.peeko/host/<指纹>/`，包装成标准 `.app bundle`（带品牌图标），所以 Dock / ⌘Tab 显示的是 Peeko 猫咪图标。用户工程里没有任何工具文件。
- **用户工程保持干净**：`attach` 不写任何文件；`init` 生成的是标准 SwiftPM 可执行工程，没有 Peeko 依赖或配置文件。项目配置只在 `~/.peeko/sessions/<hash>/project.json`。
- **桥接契约极小**：`swift/Sources/PeekoKit/LPViewFactory.swift` 只有一个协议 + C 符号名；dylib 用 `-undefined dynamic_lookup`，宿主用 `-export_dynamic`。
- **多项目隔离**：交换目录按项目绝对路径 hash 区分（`~/.peeko/sessions/<hash>/`），不会互相干扰。会话标记会按进程存活状态自动清理，不会残留。
- **不卸载旧 dylib**：旧视图可能仍被 SwiftUI 引用，所以只加载不 `dlclose`；保留最近 5 版。

实测（Intel Mac / macOS 14.8.9 / Swift 6.0.3 / 仅 CLT）：

| 环节 | 耗时 |
|---|---|
| 宿主首次编译 | 约 3.5 分钟（之后走缓存，秒级） |
| 预览 dylib 热替换 | 约 2.5~6.5 秒（冷缓存偏慢，之后约 2~3 秒） |

Apple Silicon 通常更快。

## 排错

- **保存没反应**：确认 `npx peekoo dev` 在跑、改的是 `attach` 探测到的源码目录（启动时日志会显示）。
- **入口发现失败**：终端会列出检测到的 View 类型，用 `npx peekoo dev --entry=类型名` 指定。
- **状态条报「缺少符号 lp_make_factory」**：重启 dev server（shim 生成被破坏）。
- **预览代码找不到宿主 internal 类型**：预览是独立模块，跨模块只能用 `public` API。
- **`swift build` 报 sandbox 错误**：加 `LP_BUILD_ARGS="--disable-sandbox"`。

## 包结构

```
Peeko/
├── assets/peeko-banner.jpg        # 品牌横幅（README 头部）
├── package.json                   # npm 包：bin + files + chokidar 依赖
├── bin/lp.mjs                     # CLI 入口：attach / init / dev / verify
├── lib/
│   ├── i18n.mjs                   # 中英文词典（CLI 提示）
│   ├── common.mjs                 # 工具函数 / 缓存路径
│   ├── attach.mjs                 # ⭐ 就地接入已有项目
│   ├── layout.mjs                 # 源码布局探测（SwiftPM / Xcode / 散装）
│   ├── project.mjs                # 项目配置（只写缓存，不碰项目）
│   ├── init.mjs                   # 生成干净 SwiftUI 工程
│   ├── dev.mjs                    # dev server：发现 / 编译 / 热替换
│   ├── discover.mjs               # 入口视图 + 资源发现
│   ├── platform.mjs               # 项目平台探测（自动选设备）
│   ├── sessions.mjs               # 多窗口管理
│   ├── sanitize.mjs               # 剥离 #Preview
│   └── host.mjs                   # 宿主编译、缓存与 .app 包装
├── swift/                         # 宿主 SwiftPM 源码（编译到 ~/.peeko）
│   ├── Package.swift
│   └── Sources/PeekoKit + Peeko   # 含设备预设、设备画布与 L10n.swift
├── 集成指南.md                     # 接入说明
└── 方案梳理.md / PRD.md            # 决策历史
```

## 为什么不用 Injection（原方案）

原方案依赖 InjectionNext/SweetPad，实测三条硬阻塞：

1. `npx @sweetpad/hotreload` **npm 包不存在**（registry 404）。
2. **Injection 必须有 Xcode**：依赖 Xcode SourceKit / DerivedData 的 `.xcactivitylog` / patch Xcode 内 `swift-frontend`。
3. 唯一无 Xcode 的 **SwiftReload** 只处理 `func`/`class`，**struct 与计算属性（`var body`）不处理**，撑不起 SwiftUI。

改成自研薄编译层：不做语法补丁、不做方法替换，只是「把源码整体重编成 dylib + 宿主重建视图」。代价是 `@State` 不保留，换来真正零 Xcode 依赖。
