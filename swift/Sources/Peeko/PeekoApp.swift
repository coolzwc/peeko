import SwiftUI
import AppKit
import PeekoKit

/// 预览宿主：等价于 Xcode 的 Canvas。
/// 支持两种形态（在 Settings 里切换，默认普通窗口）：
///   · 普通窗口 WindowGroup —— 像 Canvas 的大面板
///   · 菜单栏   MenuBarExtra —— 常驻状态栏，点开即预览
/// 两种形态都能在“单视图 / 多变体面板”之间切换。
///
/// 被预览的视图**不在本 target 里**，由 `npm run dev` 编译成 dylib 热替换进来。
@main
struct PeekoApp: App {
    /// 多窗口时用于区分：dev server 通过 LP_SESSION_LABEL 传入「项目名 · 会话ID」。
    private static let windowTitle: String = {
        let label = ProcessInfo.processInfo.environment["LP_SESSION_LABEL"] ?? ""
        return label.isEmpty ? "Peeko" : "Peeko · \(label)"
    }()

    /// 热替换代理：轮询 .hotreload、dlopen、发布新视图。持有它避免被释放。
    @StateObject private var agent = HotReloadAgent()

    /// 形态：0 = 普通窗口，1 = 菜单栏
    @AppStorage("previewMode") private var previewMode = 0
    /// 内容：0 = 单视图，1 = 多变体面板
    @AppStorage("showVariants") private var showVariants = false
    /// 内容：0 = 原始尺寸，1 = 设备画布（MacBook/iPad/iPhone）
    @AppStorage("peeko.deviceMode") private var deviceMode = 1
    /// CLI 探测到的项目平台，用于自动选默认设备
    private static let autoPlatform = ProcessInfo.processInfo.environment["LP_PLATFORM"]

    /// 菜单栏图标：用 Peeko 猫脸彩版（peeko-menubar）缩到 18pt。
    /// 保留彩色而非模板图 —— 猫咪的粉腮红/大眼睛在单色剪影下会失去辨识度。
    private static let menuBarImage: NSImage? = {
        guard let url = Bundle.module.url(forResource: "peeko-menubar", withExtension: "png"),
              let img = NSImage(contentsOf: url) else { return nil }
        let size = NSSize(width: 18, height: 18)
        let small = NSImage(size: size)
        small.lockFocus()
        img.draw(in: NSRect(origin: .zero, size: size))
        small.unlockFocus()
        return small
    }()

    init() {
        // 品牌图标：设置应用图标（Dock / 窗口 / 关于面板）
        // Bundle.module 指向 SwiftPM 打包的 Resources/Peeko.icns
        if let app = NSApp,
           let iconURL = Bundle.module.url(forResource: "Peeko", withExtension: "icns"),
           let icon = NSImage(contentsOf: iconURL) {
            app.applicationIconImage = icon
        }

        // 开发自检（npm run verify）：加载一次预览模块后退出，不弹窗
        if ProcessInfo.processInfo.environment["LP_SELFTEST"] == "1" {
            HotReloadAgent().runSelfTestAndExit()
        }
    }

    var body: some Scene {
        // 普通窗口形态
        WindowGroup(Self.windowTitle) {
            PreviewContainer(agent: agent, showVariants: showVariants, deviceMode: deviceMode, autoPlatform: Self.autoPlatform)
                .frame(minWidth: 640, minHeight: 520)
                .onAppear {
                    agent.start()
                    applyMode()
                }
                .onChange(of: previewMode) { _, _ in applyMode() }
        }
        .windowResizability(.contentSize)
        .commands {
            PeekoCommands(autoPlatform: Self.autoPlatform)
        }

        // 菜单栏形态：常驻状态栏，点开弹出面板。图标用 Peeko logo（回退 eye）
        MenuBarExtra {
            VStack(spacing: 0) {
                PreviewContainer(agent: agent, showVariants: showVariants, deviceMode: deviceMode, autoPlatform: Self.autoPlatform)
                    .frame(width: showVariants ? 1100 : 640)
                Divider()
                HStack {
                    Button(L10n.showMainWindow) { showMainWindow() }
                    SettingsLink { Text(L10n.settings) }
                    Spacer()
                    Button(L10n.quit) { NSApp.terminate(nil) }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
            .onAppear { agent.start() }
        } label: {
            if let icon = Self.menuBarImage {
                Image(nsImage: icon)
            } else {
                Image(systemName: "eye")
            }
        }
        .menuBarExtraStyle(.window)

        // Cmd+, 偏好设置：切换形态 / 变体
        Settings {
            SettingsView()
        }
    }

    /// 菜单栏形态下隐藏主窗口与 Dock 图标；普通窗口形态恢复。
    /// （原方案用 macOS 15 的 defaultLaunchBehavior，工程目标是 macOS 14，改用 activation policy）
    private func applyMode() {
        let accessory = previewMode == 1
        NSApp.setActivationPolicy(accessory ? .accessory : .regular)
        if accessory {
            NSApp.windows
                .filter { $0.title.hasPrefix("Peeko") }
                .forEach { $0.orderOut(nil) }
        } else {
            showMainWindow()
        }
    }

    private func showMainWindow() {
        NSApp.setActivationPolicy(.regular)
        NSApp.windows
            .filter { $0.title.hasPrefix("Peeko") }
            .forEach { $0.makeKeyAndOrderFront(nil) }
        NSApp.activate(ignoringOtherApps: true)
    }
}

/// 预览内容 + 状态条。
/// - macOS 项目（native）：root 直接填满窗口，不缩放、不套设备框 —— 所见即本机运行效果
/// - iOS/iPad 项目：套设备画布等比缩放；设备选择在顶部菜单栏，不占内容区
struct PreviewContainer: View {
    @ObservedObject var agent: HotReloadAgent
    let showVariants: Bool
    let deviceMode: Int
    let autoPlatform: String?

    @AppStorage("peeko.deviceId") private var deviceId: String = ""

    private var effectiveId: String {
        deviceId.isEmpty ? PeekoDevices.defaultId(for: autoPlatform) : deviceId
    }
    private var isNative: Bool {
        PeekoDevices.isNative(effectiveId)
    }
    private var device: PeekoDevice {
        PeekoDevices.device(id: effectiveId)
            ?? PeekoDevices.device(id: PeekoDevices.defaultId(for: autoPlatform))!
    }

    var body: some View {
        VStack(spacing: 0) {
            if let root = agent.root {
                if showVariants {
                    PreviewVariantsView(root: root, autoPlatform: autoPlatform)
                } else if deviceMode == 1 && !isNative {
                    // iPhone / iPad：按真机逻辑尺寸布局，再等比缩放绘制
                    DeviceFrameView(device: device, root: root, scheme: .light)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    // macOS 原生：直接渲染，窗口即实际尺寸
                    root
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else {
                PreviewPlaceholder(message: agent.message)
            }
            Divider()
            PreviewStatusBar(agent: agent)
        }
        .onAppear {
            if deviceId.isEmpty { deviceId = PeekoDevices.defaultId(for: autoPlatform) }
        }
    }
}

/// 顶部菜单栏里的「预览设备」菜单 —— 不占用内容区。
/// 菜单项即选即生效，选中项打勾；macOS 项目默认「本机原生」。
struct PeekoCommands: Commands {
    let autoPlatform: String?
    @AppStorage("peeko.deviceId") private var deviceId: String = ""

    private var effectiveId: String {
        deviceId.isEmpty ? PeekoDevices.defaultId(for: autoPlatform) : deviceId
    }

    var body: some Commands {
        CommandMenu(L10n.previewDevice) {
            Button {
                deviceId = PeekoDevices.nativeId
            } label: {
                if PeekoDevices.isNative(effectiveId) {
                    Label(L10n.nativeDevice, systemImage: "checkmark")
                } else {
                    Text(L10n.nativeDevice)
                }
            }
            Divider()
            ForEach(PeekoDevice.Category.allCases, id: \.self) { cat in
                Menu(cat.rawValue) {
                    ForEach(PeekoDevices.all.filter { $0.category == cat }) { dev in
                        Button {
                            deviceId = dev.id
                        } label: {
                            if effectiveId == dev.id {
                                Label("\(dev.name) · \(Int(dev.width))×\(Int(dev.height))", systemImage: "checkmark")
                            } else {
                                Text("\(dev.name) · \(Int(dev.width))×\(Int(dev.height))")
                            }
                        }
                    }
                }
            }
            Divider()
            Button(L10n.restoreAuto) {
                deviceId = PeekoDevices.defaultId(for: autoPlatform)
            }
        }
    }
}

struct SettingsView: View {
    @AppStorage("previewMode") private var previewMode = 0
    @AppStorage("showVariants") private var showVariants = false
    @AppStorage("peeko.deviceMode") private var deviceMode = 1
    @AppStorage("peeko.deviceId") private var deviceId = ""
    private let autoPlatform = ProcessInfo.processInfo.environment["LP_PLATFORM"]

    var body: some View {
        Form {
            Picker(L10n.appearance, selection: $previewMode) {
                Text(L10n.windowMode).tag(0)
                Text(L10n.menuBarMode).tag(1)
            }
            Toggle(L10n.deviceScale, isOn: Binding(
                get: { deviceMode == 1 },
                set: { deviceMode = $0 ? 1 : 0 }
            ))
            Toggle(L10n.variants, isOn: $showVariants)

            Section(L10n.previewDevice) {
                Text(L10n.deviceTip)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                if let p = autoPlatform {
                    Text("\(L10n.projectPlatform)：\(p) → \(L10n.autoMatch) \(PeekoDevices.isNative(PeekoDevices.defaultId(for: p)) ? L10n.nativeDevice : (PeekoDevices.device(id: PeekoDevices.defaultId(for: p))?.name ?? "-"))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Button(L10n.restoreAuto) { deviceId = PeekoDevices.defaultId(for: autoPlatform) }
            }

            Section(L10n.hotswapHelp) {
                Text(L10n.hotswapTip1)
                Text(L10n.hotswapTip2)
                Text(L10n.hotswapTip3)
                    .foregroundStyle(.secondary)
            }
            .font(.caption)
        }
        .padding(20)
        .frame(width: 440)
        .navigationTitle(L10n.settingsTitle)
    }
}
