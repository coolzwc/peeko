// 轻量自测：入口发现 + #Preview 剥离（不依赖 swift 编译，CI 秒级）
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { discoverEntry } from '../lib/discover.mjs'
import { stripPreviews } from '../lib/sanitize.mjs'
import { detectLayout, collectSwiftFiles } from '../lib/layout.mjs'
import { projectConfigPath, readProjectConfig, writeProjectConfig, removeProjectConfig } from '../lib/project.mjs'
import { detectPlatform } from '../lib/platform.mjs'

let pass = 0
const ok = (name, fn) => { fn(); pass++; console.log(`  ✓ ${name}`) }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-selftest-'))
const w = (name, text) => { const p = path.join(tmp, name); fs.writeFileSync(p, text); return p }

console.log('Peeko selftest')

ok('从 WindowGroup 发现入口（简单）', () => {
  const f = w('a.swift', `@main struct FooApp: App {\n  var body: some Scene { WindowGroup { RootView() } }\n}\nstruct RootView: View { var body: some View { EmptyView() } }`)
  assert.equal(discoverEntry([f]).type, 'RootView')
})

ok('从 WindowGroup 发现入口（带标题 + 导航容器）', () => {
  const f = w('b.swift', `@main struct BarApp: App {\n  var body: some Scene {\n    WindowGroup("窗口") {\n      NavigationStack { HomeView() }\n    }\n  }\n}\nstruct HomeView: View { var body: some View { EmptyView() } }`)
  assert.equal(discoverEntry([f]).type, 'HomeView')
})

ok('多个 View 时按 ContentView 兜底', () => {
  const f = w('c.swift', `@main struct ZApp: App { var body: some Scene { WindowGroup { Anything() } } }\nstruct AView: View { var body: some View { EmptyView() } }\nstruct ContentView: View { var body: some View { EmptyView() } }`)
  // Anything 不在 viewTypes 里 → A 名字推断失败 → 唯一 View 也失败（2 个）→ ContentView 兜底
  assert.equal(discoverEntry([f]).type, 'ContentView')
})

ok('显式 --entry 优先', () => {
  const f = w('d.swift', `struct ContentView: View { var body: some View { EmptyView() } }`)
  assert.equal(discoverEntry([f], 'MyView').type, 'MyView')
})

ok('剥离 #Preview（含字符串内花括号）', () => {
  const s = `struct V: View {\n var body: some View { Text("{") }\n}\n#Preview("Dark") {\n  V().padding()\n}\nstruct W: View { var body: some View { EmptyView() } }`
  const r = stripPreviews(s)
  assert.ok(!r.includes('#Preview'))
  assert.ok(r.includes('Text("{")'))
  assert.ok(r.includes('struct W'))
})

ok('无 #Preview 时原样返回', () => {
  const s = `struct V: View { var body: some View { EmptyView() } }`
  assert.equal(stripPreviews(s), s)
})

ok('探测 SwiftPM 布局（Sources/）', () => {
  const proj = path.join(tmp, 'spm')
  fs.mkdirSync(path.join(proj, 'Sources', 'App'), { recursive: true })
  fs.writeFileSync(path.join(proj, 'Package.swift'), '// swift-tools-version: 5.9')
  fs.writeFileSync(path.join(proj, 'Sources', 'App', 'V.swift'), 'struct V: View { var body: some View { EmptyView() } }')
  const l = detectLayout(proj)
  assert.equal(l.via, 'SwiftPM Sources/')
  assert.equal(l.files.length, 1)
  assert.equal(l.hasPackageSwift, true)
})

ok('探测 Xcode 式散装布局（源码在自定义目录）', () => {
  const proj = path.join(tmp, 'xcodeish')
  fs.mkdirSync(path.join(proj, 'MyApp', 'Views'), { recursive: true })
  fs.mkdirSync(path.join(proj, '.build'), { recursive: true })
  fs.writeFileSync(path.join(proj, 'MyApp', 'Views', 'V.swift'), 'struct V: View { var body: some View { EmptyView() } }')
  fs.writeFileSync(path.join(proj, '.build', 'junk.swift'), 'not a source')
  const l = detectLayout(proj)
  assert.ok(l.via.startsWith('递归发现'))
  assert.equal(l.files.length, 1)
  assert.ok(l.files[0].includes('MyApp'))
})

ok('递归扫描跳过 node_modules / .build', () => {
  const proj = path.join(tmp, 'skip')
  fs.mkdirSync(path.join(proj, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(proj, 'node_modules', 'x.swift'), 'junk')
  fs.writeFileSync(path.join(proj, 'A.swift'), 'ok')
  assert.equal(collectSwiftFiles(proj).length, 1)
})

ok('项目配置只读写缓存路径，不落项目目录', () => {
  const proj = path.join(tmp, 'cfgproj')
  fs.mkdirSync(proj, { recursive: true })
  assert.equal(readProjectConfig(proj), null)
  const p = writeProjectConfig(proj, { entry: 'RootView', watchDirs: ['Sources'] })
  assert.ok(p.includes('.peeko'))
  assert.equal(readProjectConfig(proj).entry, 'RootView')
  assert.equal(fs.readdirSync(proj).length, 0, '项目目录应保持空')
  removeProjectConfig(proj)
  assert.equal(readProjectConfig(proj), null)
})

ok('平台探测：macOS Package.swift', () => {
  const proj = path.join(tmp, 'pf-mac')
  fs.mkdirSync(proj, { recursive: true })
  fs.writeFileSync(path.join(proj, 'Package.swift'), 'platforms: [.macOS(.v14)]')
  fs.writeFileSync(path.join(proj, 'A.swift'), 'import SwiftUI')
  assert.equal(detectPlatform(proj, [path.join(proj, 'A.swift')]), 'macOS')
})

ok('平台探测：iOS 源码 import UIKit', () => {
  const proj = path.join(tmp, 'pf-ios')
  fs.mkdirSync(proj, { recursive: true })
  fs.writeFileSync(path.join(proj, 'A.swift'), 'import UIKit\nimport SwiftUI')
  assert.equal(detectPlatform(proj, [path.join(proj, 'A.swift')]), 'iOS')
})

ok('平台探测：无声明为 unknown', () => {
  const proj = path.join(tmp, 'pf-none')
  fs.mkdirSync(proj, { recursive: true })
  fs.writeFileSync(path.join(proj, 'A.swift'), 'import SwiftUI')
  assert.equal(detectPlatform(proj, [path.join(proj, 'A.swift')]), 'unknown')
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`\n全部通过：${pass} 项`)
