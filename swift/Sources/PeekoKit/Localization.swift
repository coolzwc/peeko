import Foundation

/// Peeko 宿主界面文案（中英）。
/// 语言取自 CLI 通过环境变量传入的 LP_LANG（zh/en）；未指定时跟随系统首选语言。
/// 中文环境显示中文，其余显示英文。
public enum L10n {
    public static var isZh: Bool {
        let raw = ProcessInfo.processInfo.environment["LP_LANG"]?
            .lowercased() ?? Locale.current.language.languageCode?.identifier.lowercased() ?? "en"
        return raw.hasPrefix("zh")
    }

    // MARK: - 菜单栏 / 设置
    public static var showMainWindow: String { isZh ? "显示主窗口" : "Show Main Window" }
    public static var settings: String { isZh ? "设置…" : "Settings…" }
    public static var quit: String { isZh ? "退出" : "Quit" }
    public static var previewDevice: String { isZh ? "预览设备" : "Preview Device" }
    public static var nativeDevice: String { isZh ? "本机原生（不缩放）" : "Native (no scaling)" }
    public static var restoreAuto: String { isZh ? "恢复为项目自动匹配" : "Restore Project Default" }

    // MARK: - 设置面板
    public static var appearance: String { isZh ? "形态" : "Appearance" }
    public static var windowMode: String { isZh ? "普通窗口" : "Window" }
    public static var menuBarMode: String { isZh ? "菜单栏" : "Menu Bar" }
    public static var deviceScale: String {
        isZh ? "设备画布缩放（仅 iOS/iPad 项目；macOS 项目始终原生不缩放）"
             : "Device canvas scaling (iOS/iPad only; macOS always native)"
    }
    public static var variants: String { isZh ? "多变体面板（浅色/深色并排）" : "Variants (light/dark side by side)" }
    public static var deviceTip: String {
        isZh ? "顶部菜单栏「预览设备」可随时切换；macOS 项目默认本机原生，iOS 项目默认 iPhone 15 Pro。"
             : "Switch anytime from the top menu \"Preview Device\". macOS defaults to native, iOS to iPhone 15 Pro."
    }
    public static var projectPlatform: String { isZh ? "项目平台" : "Project platform" }
    public static var autoMatch: String { isZh ? "自动匹配" : "auto-matched" }
    public static var hotswapHelp: String { isZh ? "热替换说明" : "Hot Reload" }
    public static var hotswapTip1: String { isZh ? "在项目里改代码：保存即热替换，约 2~5 秒。" : "Edit code in your project: saving hot-reloads in ~2–5 seconds." }
    public static var hotswapTip2: String { isZh ? "@AppStorage 跨热替换保留；@State 会重置。" : "@AppStorage survives hot reloads; @State resets." }
    public static var hotswapTip3: String { isZh ? "入口视图自动识别；识别不了用 --entry=类型名 指定。" : "Entry view is auto-discovered; use --entry=<Type> if it fails." }
    public static var settingsTitle: String { isZh ? "Peeko 设置" : "Peeko Settings" }

    // MARK: - 状态条 / 占位
    public static func hotswapCount(_ n: Int) -> String { isZh ? "热更 ×\(n)" : "reloads ×\(n)" }
    public static var statusHelp: String {
        isZh ? "@AppStorage 跨热替换保留；@State 会重置。编译错误详情见终端。"
             : "@AppStorage survives hot reloads; @State resets. See terminal for full compile errors."
    }
    public static var runDevHint: String { isZh ? "在项目根目录执行 npx peeko dev" : "Run npx peeko dev in your project root" }

    // MARK: - 热替换代理日志 / 状态
    public static var waiting: String { isZh ? "等待预览模块…" : "Waiting for preview module…" }
    public static func reloadDir(_ path: String) -> String { isZh ? "热替换目录：\(path)" : "Hot reload dir: \(path)" }
    public static func dlopenFail(_ detail: String) -> String { isZh ? "dlopen 失败：\(detail)" : "dlopen failed: \(detail)" }
    public static func missingSymbol(_ symbol: String, _ detail: String) -> String {
        isZh ? "缺少符号 \(symbol)：\(detail)" : "Missing symbol \(symbol): \(detail)"
    }
    public static func wrongFactoryType(_ type: String) -> String {
        isZh ? "工厂未遵循 LPViewFactory（实际类型 \(type)）" : "Factory does not conform to LPViewFactory (actual: \(type))"
    }
    public static func loaded(_ name: String) -> String { isZh ? "已加载 \(name)" : "Loaded \(name)" }
    public static func reloaded(_ n: Int, _ name: String) -> String { isZh ? "✅ 热更 ×\(n)：\(name)" : "✅ reload ×\(n): \(name)" }
    public static func compileFailed(_ summary: String) -> String {
        isZh ? "编译失败（界面保留上一版）：\(summary)" : "Build failed (keeping previous view): \(summary)"
    }
    public static var compileFailedLog: String { isZh ? "🛑 编译失败，保留上一版界面" : "🛑 Build failed; keeping previous view" }
}
