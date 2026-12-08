// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "PeekoHost",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "PeekoKit", targets: ["PeekoKit"])
    ],
    targets: [
        // 桥接契约 + 热替换代理：预览 dylib 会 import PeekoKit。
        .target(name: "PeekoKit", path: "Sources/PeekoKit"),
        // 预览宿主 app：窗口 / 菜单栏双形态 + 多变体面板。
        .executableTarget(
            name: "PeekoHost",
            dependencies: ["PeekoKit"],
            path: "Sources/Peeko",
            // 品牌图标：Dock 图标 + 窗口标题栏图标 + 菜单栏图标（猫脸彩版）
            resources: [
                .copy("Resources/Peeko.icns"),
                .copy("Resources/peeko-512.png"),
                .copy("Resources/peeko-menubar.png")
            ],
            linkerSettings: [
                // 导出宿主符号，预览 dylib 才能在 dlopen 时解析到 LPViewFactory
                // 的协议描述符（配合 dylib 侧的 -undefined dynamic_lookup）。
                .unsafeFlags(["-Xlinker", "-export_dynamic"], .when(configuration: .debug))
            ]
        )
    ],
    swiftLanguageModes: [.v5]
)
