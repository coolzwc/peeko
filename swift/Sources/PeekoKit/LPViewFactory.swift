import SwiftUI

/// 宿主与「预览 dylib」之间的唯一契约。
///
/// 预览 dylib 由 `npm run dev` 用 swiftc 把 `Preview/` 目录编译而成，
/// 它必须导出一个 C 符号（见 `lpMakeFactorySymbol`），返回遵循本协议的实例。
/// 宿主 dlopen 之后通过这个协议拿到 `AnyView`，替换窗口里的根视图。
///
/// 注意：预览 dylib 是独立模块，只能访问本模块的 `public` API。
public protocol LPViewFactory {
    func makeView() -> AnyView
}

/// 预览 dylib 必须导出的 C 函数名。
/// dylib 侧用 `@_cdecl("lp_make_factory")` 声明，宿主用 `dlsym` 查找。
public let lpMakeFactorySymbol = "lp_make_factory"

/// 预览 dylib 侧工厂函数的 C 签名。
public typealias LPMakeFactoryFn = @convention(c) () -> UnsafeMutableRawPointer
