import SwiftUI
import Foundation

/// 预览宿主容器：把热替换代理拿到的 `AnyView` 渲染出来，并附带状态条。
///
/// 接到自己的项目里时，用它包住预览内容即可：
/// ```swift
/// PreviewHost(agent: agent)
///     .onAppear { agent.start() }
/// ```
///
/// 想要自定义布局（比如多变体并排），用 `agent.root` + `PreviewStatusBar` 自己拼。
public struct PreviewHost: View {
    @ObservedObject public var agent: HotReloadAgent

    public init(agent: HotReloadAgent) {
        self.agent = agent
    }

    public var body: some View {
        VStack(spacing: 0) {
            if let root = agent.root {
                root
            } else {
                PreviewPlaceholder(message: agent.message)
            }
            Divider()
            PreviewStatusBar(agent: agent)
        }
    }
}

/// 状态条：消除「改了没反应」的困惑。
public struct PreviewStatusBar: View {
    @ObservedObject public var agent: HotReloadAgent

    public init(agent: HotReloadAgent) {
        self.agent = agent
    }

    private var color: Color {
        switch agent.status {
        case .ready: return .green
        case .failed: return .red
        case .waiting: return .orange
        }
    }

    public var body: some View {
        HStack(spacing: 8) {
            Circle()
                .fill(color)
                .frame(width: 8, height: 8)
            Text(agent.message)
                .font(.caption)
                .lineLimit(2)
            Spacer()
            if let session = ProcessInfo.processInfo.environment["LP_SESSION_ID"], !session.isEmpty {
                Text(session)
                    .font(.caption.monospaced())
                    .foregroundStyle(.tertiary)
            }
            Text(L10n.hotswapCount(agent.generation))
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(.bar)
        .help(L10n.statusHelp)
    }
}

/// 还没有任何预览模块时的占位。
public struct PreviewPlaceholder: View {
    public let message: String

    public init(message: String) {
        self.message = message
    }

    public var body: some View {
        VStack(spacing: 12) {
            ProgressView()
            Text(message)
                .font(.callout)
                .foregroundStyle(.secondary)
            Text(L10n.runDevHint)
                .font(.caption.monospaced())
                .foregroundStyle(.tertiary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(24)
    }
}
