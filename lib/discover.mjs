// 从用户「原样复制」的 SwiftUI 工程里自动发现入口视图。
// 不要求用户写任何约定代码：解析 @main App 的 WindowGroup 即可。
import fs from 'node:fs'
import path from 'node:path'

// SwiftUI 内置容器/视图，不是用户入口
const BUILTINS = new Set([
  'NavigationStack', 'NavigationView', 'VStack', 'HStack', 'ZStack', 'Group', 'List',
  'ScrollView', 'TabView', 'GeometryReader', 'AnyView', 'EmptyView', 'Text', 'Image',
  'Button', 'Spacer', 'Divider', 'Color', 'Rectangle', 'RoundedRectangle', 'Circle',
  'NavigationLink', 'ForEach', 'If', 'HSplitView', 'VSplitView', 'NavigationSplitView',
])

/**
 * 发现入口类型名。
 * @param {string[]} files 用户的 .swift 源码文件列表
 * @param {string|undefined} explicit 用户显式指定的类型名（优先级最高）
 * @returns {{ type: string, via: string, candidates: string[] }}
 */
import { t } from './i18n.mjs'

export function discoverEntry(files, explicit) {
  const sources = files.map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }))
  const all = sources.map((s) => s.text).join('\n')

  // 收集所有 struct Name: View（用户自定义视图）
  const viewTypes = new Set()
  for (const m of all.matchAll(/\bstruct\s+(\w+)\s*:[^{]*\bView\b/g)) viewTypes.add(m[1])
  for (const m of all.matchAll(/\bstruct\s+(\w+)\s*:\s*View\b/g)) viewTypes.add(m[1])

  if (explicit) return { type: explicit, via: t('viaExplicit'), candidates: [...viewTypes] }

  // 1) WindowGroup { ... } 里的第一个「自定义」大写标识符
  for (const s of sources) {
    const wg = s.text.match(/WindowGroup\s*(?:\([^)]*\))?\s*\{([\s\S]*?)\n\s*\}/)
      || s.text.match(/WindowGroup\s*(?:\([^)]*\))?\s*\{([^\n]*)\}/)
    if (wg) {
      for (const m of wg[1].matchAll(/\b([A-Z]\w*)\s*(?:\(|\{)/g)) {
        const name = m[1]
        if (!BUILTINS.has(name) && (viewTypes.has(name) || isLikelyView(name, all))) {
          return { type: name, via: 'WindowGroup', candidates: [...viewTypes] }
        }
      }
    }
  }

  // 2) @main struct FooApp: App → 猜 FooView / FooContentView
  const appMatch = all.match(/@main\s+struct\s+(\w+)\s*:\s*App/)
  if (appMatch) {
    const base = appMatch[1].replace(/App$/, '')
    for (const guess of [`${base}View`, `${base}ContentView`, 'ContentView']) {
      if (viewTypes.has(guess)) return { type: guess, via: t('viaAppInfer'), candidates: [...viewTypes] }
    }
  }

  // 3) 唯一的用户 View
  if (viewTypes.size === 1) {
    return { type: [...viewTypes][0], via: t('viaOnlyView'), candidates: [...viewTypes] }
  }

  // 4) 名字叫 ContentView 的直接选
  if (viewTypes.has('ContentView')) {
    return { type: 'ContentView', via: t('viaConvention'), candidates: [...viewTypes] }
  }

  return { type: '', via: t('viaFailed'), candidates: [...viewTypes] }
}

function isLikelyView(name, all) {
  // 在该文件里声明过 struct Name: View 就算（跨文件已在 viewTypes 覆盖）
  return new RegExp(`struct\\s+${name}\\s*:[^{]*View`).test(all)
}

/**
 * 编译期需要的资源：用户工程里的 xcassets / 资源目录。
 * 返回要加入 swiftc 的资源参数（把资源 bundle 编进预览 dylib）。
 */
export function discoverResources(projectRoot, files) {
  const dirs = new Set()
  for (const f of files) {
    let d = path.dirname(f)
    while (d.startsWith(projectRoot) && d !== projectRoot) {
      for (const name of fs.readdirSync(d)) {
        if (name.endsWith('.xcassets')) {
          const p = path.join(d, name)
          if (fs.statSync(p).isDirectory()) dirs.add(p)
        }
      }
      d = path.dirname(d)
    }
  }
  return [...dirs]
}
