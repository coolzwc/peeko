// npx peekoo init <dir> —— 生成一个干净的 SwiftUI 工程。
// 工程里没有任何 Peeko 依赖/配置，用户可以原样 swift build / 用 Xcode 打开。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { log, die, C, t } from './common.mjs'
import { isZh } from './i18n.mjs'
import { ensureHost } from './host.mjs'
import { detectLayout } from './layout.mjs'
import { runAttach } from './attach.mjs'

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function swiftIdentifier(name) {
  const s = name.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1')
  return s || 'PreviewApp'
}

export async function runInit(args) {
  const positional = args.filter((a) => !a.startsWith('-'))

  // 无参数 + 当前目录已是 Swift 项目 → 就地接入（用户最常用的形态）
  if (!positional.length) {
    const layout = detectLayout(process.cwd())
    if (layout) {
      log('init', t('existingProject'), C.cyan)
      await runAttach(args)
      return
    }
  }

  const dirName = positional[0] || 'my-swiftui-app'
  const target = path.resolve(process.cwd(), dirName)
  const appName = swiftIdentifier(path.basename(target))

  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    die(t('dirExists', target))
  }

  log('init', `${t('createProject')} ${path.basename(target)}/`, C.cyan)
  fs.mkdirSync(path.join(target, 'Sources', appName), { recursive: true })

  writeFile(path.join(target, 'Package.swift'), packageSwift(appName))
  writeFile(path.join(target, 'Sources', appName, `${appName}App.swift`), appSwift(appName))
  writeFile(path.join(target, 'Sources', appName, 'ContentView.swift'), contentView())
  writeFile(path.join(target, '.gitignore'), gitignore())

  log('project', t('cleanProject'), C.green)
  console.log(`  ${C.dim}Package.swift · Sources/${appName}/${C.reset}`)
  console.log(`  ${C.dim}${t('noPeekoDeps')}${C.reset}`)

  // 首次编译宿主并缓存（用户选的方案：init 时自动编译）
  console.log('')
  ensureHost({ verbose: true })

  console.log('')
  log('done', `${t('nextStep')} `, C.green)
  console.log(`  ${C.cyan}cd ${dirName}${C.reset}`)
  console.log(`  ${C.cyan}npx peekoo dev${C.reset}   # ${t('devNextHint')}`)
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, content.trimStart() + '\n')
}

function packageSwift(appName) {
  return `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${appName}",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "${appName}")
    ]
)
`
}

function appSwift(appName) {
  return `import SwiftUI

@main
struct ${appName}App: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`
}

function contentView() {
  const hint = isZh ? '改这个文件，保存即预览。' : 'Edit this file — changes preview instantly.'
  const tap = isZh ? '点击' : 'Tapped'
  const times = isZh ? '次' : 'times'
  return `import SwiftUI

struct ContentView: View {
    @State private var count = 0

    var body: some View {
        VStack(spacing: 16) {
            Text("Hello, SwiftUI!")
                .font(.largeTitle.bold())
            Text("${hint}")
                .foregroundStyle(.secondary)
            Button("${tap} \\(count) ${times}") { count += 1 }
                .buttonStyle(.borderedProminent)
        }
        .padding(40)
    }
}

#Preview {
    ContentView()
}
`
}

function gitignore() {
  return `.build/
.swiftpm/
.DS_Store
`
}
