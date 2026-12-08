import SwiftUI
import PeekoKit

/// 多变体面板：同一视图在「浅色 / 深色」两个环境里并排渲染。
/// - macOS 原生模式：直接并排渲染 root（不缩放、不套设备框）
/// - iOS/iPad 模式：按设备逻辑尺寸布局后等比缩放
/// 设备选择已移到顶部菜单栏，这里不再占用内容区。
struct PreviewVariantsView: View {
    let root: AnyView
    let autoPlatform: String?
    @AppStorage("peeko.deviceId") private var deviceId: String = ""
    @AppStorage("peeko.darkMode") private var darkMode = false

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
        Group {
            if isNative {
                // macOS：直接并排渲染，尺寸就是窗口尺寸
                HStack(alignment: .top, spacing: 0) {
                    root.environment(\.colorScheme, .light)
                    if darkMode {
                        Divider()
                        root.environment(\.colorScheme, .dark)
                    }
                }
            } else {
                // iOS/iPad：设备画布等比缩放
                HStack(alignment: .top, spacing: 16) {
                    DeviceFrameView(device: device, root: root, scheme: .light)
                    if darkMode {
                        DeviceFrameView(device: device, root: root, scheme: .dark)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear {
            if deviceId.isEmpty { deviceId = PeekoDevices.defaultId(for: autoPlatform) }
        }
    }
}
