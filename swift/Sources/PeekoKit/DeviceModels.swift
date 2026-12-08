import Foundation
import SwiftUI

/// 预览设备：逻辑分辨率（pt）与外框样式。
/// 尺寸取各设备的 SwiftUI 逻辑点，不是物理像素 —— 这样 .frame / GeometryReader
/// 在预览里拿到的值和真机一致。
public struct PeekoDevice: Identifiable, Hashable {
    public let id: String
    public let name: String
    public let category: Category
    public let width: CGFloat
    public let height: CGFloat
    public let cornerRadius: CGFloat
    public let hasIsland: Bool          // 灵动岛 / 刘海
    public let bezel: CGFloat           // 外框厚度

    public enum Category: String, CaseIterable {
        case macBook = "MacBook"
        case iPad = "iPad"
        case iPhone = "iPhone"
    }

    public init(id: String, name: String, category: Category, width: CGFloat, height: CGFloat,
                cornerRadius: CGFloat, hasIsland: Bool = false, bezel: CGFloat = 6) {
        self.id = id
        self.name = name
        self.category = category
        self.width = width
        self.height = height
        self.cornerRadius = cornerRadius
        self.hasIsland = hasIsland
        self.bezel = bezel
    }

    /// 等比缩放到给定显示区域，返回显示尺寸与 scale。
    public func display(in maxWidth: CGFloat, maxHeight: CGFloat) -> (size: CGSize, scale: CGFloat) {
        let scale = min(maxWidth / width, maxHeight / height, 1)
        return (CGSize(width: width * scale, height: height * scale), scale)
    }
}

/// 内置设备预设。按逻辑分辨率（pt）。
public enum PeekoDevices {
    /// 「本机原生」：macOS 项目直接用真实窗口渲染，不套设备外框、不缩放。
    /// 这也是 macOS / 未知平台的默认选择；iOS 项目默认 iPhone 15 Pro。
    public static let nativeId = "native"

    public static let all: [PeekoDevice] = [
        // iPhone
        PeekoDevice(id: "iphone-15-pro", name: "iPhone 15 Pro", category: .iPhone,
                      width: 393, height: 852, cornerRadius: 48, hasIsland: true, bezel: 10),
        PeekoDevice(id: "iphone-15", name: "iPhone 15", category: .iPhone,
                      width: 393, height: 852, cornerRadius: 48, hasIsland: true, bezel: 10),
        PeekoDevice(id: "iphone-se", name: "iPhone SE", category: .iPhone,
                      width: 375, height: 667, cornerRadius: 24, hasIsland: false, bezel: 8),
        // iPad
        PeekoDevice(id: "ipad-pro-11", name: "iPad Pro 11″", category: .iPad,
                      width: 834, height: 1194, cornerRadius: 24, bezel: 9),
        PeekoDevice(id: "ipad-air", name: "iPad Air", category: .iPad,
                      width: 820, height: 1180, cornerRadius: 24, bezel: 9),
        PeekoDevice(id: "ipad-mini", name: "iPad mini", category: .iPad,
                      width: 744, height: 1133, cornerRadius: 20, bezel: 8),
        // MacBook（逻辑点，接近 SwiftUI macOS 窗口）
        PeekoDevice(id: "macbook-air-13", name: "MacBook Air 13″", category: .macBook,
                      width: 1440, height: 900, cornerRadius: 12, bezel: 14),
        PeekoDevice(id: "macbook-pro-14", name: "MacBook Pro 14″", category: .macBook,
                      width: 1512, height: 982, cornerRadius: 12, bezel: 16),
    ]

    /// 根据 CLI 探测到的项目平台返回默认设备 id。
    /// - macOS / unknown → "native"：直接按本机真实窗口渲染，不缩放（用户要求）
    /// - iOS → iPhone 15 Pro：手机/iPad 项目才套设备画布等比缩放
    public static func defaultId(for platform: String?) -> String {
        switch platform?.lowercased() {
        case "ios": return "iphone-15-pro"
        default: return nativeId
        }
    }

    /// 该 id 是否表示「本机原生、不缩放」。
    /// native 与所有 MacBook 预设都不缩放 —— 宿主本身跑在 Mac 上，MacBook 就是本机，
    /// 再套一层设备画布只会把界面缩小，正好是用户不想要的效果。
    /// 只有 iPad / iPhone 才走等比缩放画布。
    public static func isNative(_ id: String) -> Bool {
        if id == nativeId { return true }
        return device(id: id)?.category == .macBook
    }

    public static func device(id: String) -> PeekoDevice? {
        all.first { $0.id == id }
    }
}
