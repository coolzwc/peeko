import SwiftUI

/// 单设备预览画布：
/// 1. root 在**真实逻辑尺寸**（如 iPhone 393×852）下布局 —— GeometryReader 拿到的值跟真机一致
/// 2. 整体等比缩小到窗口能放下的大小（scaleEffect 不改布局，只改绘制）
/// 3. 外面套一层设备外框，视觉上像一台设备
public struct DeviceFrameView: View {
    public let device: PeekoDevice
    public let root: AnyView
    public let scheme: ColorScheme
    /// 是否显示设备外框
    public var showBezel: Bool = true

    public init(device: PeekoDevice, root: AnyView, scheme: ColorScheme, showBezel: Bool = true) {
        self.device = device
        self.root = root
        self.scheme = scheme
        self.showBezel = showBezel
    }

    public var body: some View {
        GeometryReader { geo in
            let available = CGSize(
                width: geo.size.width - 40,
                height: geo.size.height - 40
            )
            let display = device.display(in: available.width, maxHeight: available.height)
            let scale = display.scale

            ZStack {
                // 设备外框
                if showBezel {
                    RoundedRectangle(cornerRadius: (device.cornerRadius + device.bezel) * scale)
                        .fill(Color(nsColor: .windowBackgroundColor).opacity(0.9))
                        .overlay(
                            RoundedRectangle(cornerRadius: (device.cornerRadius + device.bezel) * scale)
                                .stroke(Color.secondary.opacity(0.35), lineWidth: 1)
                        )
                        .frame(width: display.size.width + device.bezel * 2 * scale,
                               height: display.size.height + device.bezel * 2 * scale)
                        .shadow(radius: 8, y: 4)
                }

                // 屏幕内容：真实尺寸布局 → 缩放绘制
                root
                    .frame(width: device.width, height: device.height)
                    .environment(\.colorScheme, scheme)
                    .background(Color(nsColor: .underPageBackgroundColor))
                    .clipShape(RoundedRectangle(cornerRadius: device.cornerRadius))
                    .overlay(alignment: .top) {
                        if device.hasIsland {
                            Capsule()
                                .fill(Color.black)
                                .frame(width: 78 * scale, height: 22 * scale)
                                .padding(.top, 10 * scale)
                        }
                    }
                    .scaleEffect(scale)
                    .frame(width: display.size.width, height: display.size.height)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }
}
