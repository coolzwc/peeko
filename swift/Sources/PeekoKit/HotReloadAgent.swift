import Foundation
import SwiftUI
import Darwin

/// 热替换代理：轮询 `.hotreload/` 目录，发现新的 `preview_<n>.dylib` 就 dlopen，
/// 通过 C ABI 工厂拿到 `AnyView` 并发布给宿主窗口。
///
/// 为什么用轮询而不是 FSEvents：目录里的文件是 dev server 原子 rename 进来的，
/// 250ms 轮询足够快（编译本身约 2s），且实现简单、无 fd 泄漏、无并发隔离问题。
@MainActor
public final class HotReloadAgent: ObservableObject {
    public enum Status {
        case waiting   // 还没有任何预览模块
        case ready     // 已加载最新模块
        case failed    // 最近一次加载或编译失败（界面保留上一版）
    }

    /// 当前渲染的根视图。加载失败时**不会**被清空 —— 写错语法不白屏。
    @Published public private(set) var root: AnyView?
    @Published public private(set) var status: Status = .waiting
    @Published public private(set) var message: String = L10n.waiting
    /// 成功加载的次数，即成功热更了几次
    @Published public private(set) var generation: Int = 0

    private let directory: URL
    private var timer: Timer?
    private var loadedName: String?
    private var lastErrorStamp: Date?
    /// 持有已加载的 dylib 句柄，绝不 dlclose —— 旧视图可能仍在被 SwiftUI 引用。
    private var handles: [UnsafeMutableRawPointer] = []

    /// - Parameter directory: 热替换目录。默认读环境变量 `LP_HOTRELOAD_DIR`，
    ///   再默认 `<当前工作目录>/.hotreload`（dev server 会通过环境变量传入）。
    public init(directory: String? = nil) {
        let path = directory
            ?? ProcessInfo.processInfo.environment["LP_HOTRELOAD_DIR"]
            ?? (FileManager.default.currentDirectoryPath + "/.hotreload")
        self.directory = URL(fileURLWithPath: path)
    }

    public func start() {
        guard timer == nil else { return }
        log(L10n.reloadDir(directory.path))
        scan()
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in
            // Timer 在主 RunLoop 上触发，这里显式声明主线程隔离
            MainActor.assumeIsolated { self?.scan() }
        }
        // .common 模式：窗口拖拽 / 菜单跟踪时也要继续轮询
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    public func stop() {
        timer?.invalidate()
        timer = nil
    }

    /// 开发自检：不弹窗，加载一次最新模块后退出。供 `npm run verify` 使用。
    public func runSelfTestAndExit() -> Never {
        scan()
        if status == .ready {
            print("LP_SELFTEST OK generation=\(generation) file=\(loadedName ?? "-")")
            exit(0)
        } else {
            print("LP_SELFTEST FAIL \(message)")
            exit(1)
        }
    }

    // MARK: - 扫描与加载

    private func scan() {
        syncCompileError()
        guard let newest = newestPreviewDylib() else { return }
        let name = newest.lastPathComponent
        guard name != loadedName else { return }
        load(newest, name: name)
    }

    private func newestPreviewDylib() -> URL? {
        guard let items = try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: nil
        ) else { return nil }
        return items
            .filter { $0.pathExtension == "dylib" && $0.lastPathComponent.hasPrefix("preview_") }
            .max { Self.generation(of: $0) < Self.generation(of: $1) }
    }

    private static func generation(of url: URL) -> Int {
        let base = url.deletingPathExtension().lastPathComponent   // preview_12
        return Int(base.dropFirst("preview_".count)) ?? 0
    }

    private func load(_ url: URL, name: String) {
        loadedName = name   // 失败也不反复重试，等下一版
        guard let handle = dlopen(url.path, RTLD_NOW) else {
            fail(L10n.dlopenFail(Self.dlerrorText()))
            return
        }
        handles.append(handle)

        guard let symbol = dlsym(handle, lpMakeFactorySymbol) else {
            fail(L10n.missingSymbol(lpMakeFactorySymbol, Self.dlerrorText()))
            return
        }
        let make = unsafeBitCast(symbol, to: LPMakeFactoryFn.self)
        let object = Unmanaged<AnyObject>.fromOpaque(make()).takeRetainedValue()
        guard let factory = object as? LPViewFactory else {
            fail(L10n.wrongFactoryType("\(type(of: object))"))
            return
        }

        root = factory.makeView()
        generation += 1
        status = .ready
        message = L10n.loaded(name)
        log(L10n.reloaded(generation, name))
    }

    // MARK: - 编译错误回显（终端有完整日志，这里只放摘要）

    private func syncCompileError() {
        let url = directory.appendingPathComponent("last_error.txt")
        guard FileManager.default.fileExists(atPath: url.path),
              let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
              let stamp = attrs[.modificationDate] as? Date else {
            // 错误文件被清掉（编译恢复成功）
            if lastErrorStamp != nil, status == .failed, root != nil {
                status = .ready
                message = L10n.loaded(loadedName ?? "-")
            }
            lastErrorStamp = nil
            return
        }
        guard stamp != lastErrorStamp else { return }
        lastErrorStamp = stamp

        let raw = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
        let summary = raw
            .split(separator: "\n", omittingEmptySubsequences: true)
            .prefix(2)
            .joined(separator: " ")
        status = .failed
        message = L10n.compileFailed(summary)
        log(L10n.compileFailedLog)
    }

    private func fail(_ text: String) {
        status = .failed
        message = text
        log("🛑 \(text)")
    }

    private static func dlerrorText() -> String {
        guard let p = dlerror() else { return "unknown" }
        return String(cString: p)
    }

    private func log(_ text: String) {
        print("[Peeko] \(text)")
        fflush(stdout)
    }
}
