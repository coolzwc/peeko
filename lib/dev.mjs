// npx peekoo dev —— 在项目根目录运行，自动发现入口并热替换预览。
//
// 与上一版最大的不同：被预览代码就是项目自身的 Sources/，**不需要 Preview/ 目录，
// 不需要约定类型名，不需要改一行代码**。工具在缓存目录里生成 shim，
// 把用户工程的全部源码 + shim 编成一个 dylib，宿主 dlopen 后渲染。
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import {
  C, log, die, run, printCompileError, swiftSources,
  runSessionDir, newSessionId, listRunSessions, writeSessionMark, cleanupSession,
  buildArgs, preflightCLT, t,
} from './common.mjs'
import { discoverEntry, discoverResources } from './discover.mjs'
import { sanitizeSources, cleanupSanitized } from './sanitize.mjs'
import { ensureHost } from './host.mjs'
import { readProjectConfig } from './project.mjs'
import { collectSwiftFiles, isSourceFile } from './layout.mjs'
import { detectPlatform } from './platform.mjs'
import { lang } from './i18n.mjs'

const KEEP = 5
const DEBOUNCE = 150

export async function runDev(args = []) {
  const restartOnly = args.includes('--restart')
  const verify = args.includes('--verify')
  const once = args.includes('--once')
  const entryOpt = argValue(args, '--entry')
  const sessionOpt = argValue(args, '--session')
  const root = process.cwd()

  preflightCLT()

  // 每个 dev 进程一个独立会话：多终端同时跑同一项目也不会互相覆盖 dylib / 误报错误。
  // generate 模式用随机 ID；verify/once 是一次性会话，随机 ID 即可，跑完清理。
  const taken = new Set(listRunSessions(root).map((s) => s.id))
  let sessionId = sessionOpt || newSessionId()
  if (taken.has(sessionId)) {
    log('session', t('sessionTaken', sessionId), C.yellow)
    sessionId = newSessionId()
  }
  const hot = runSessionDir(root, sessionId)

  // 优先用 attach 写入的配置（支持非标准源码布局）；否则按默认 Sources/ 扫描。
  const cfg = readProjectConfig(root)
  const watchDirs = cfg?.watchDirs?.length
    ? cfg.watchDirs.map((d) => path.resolve(root, d))
    : [path.join(root, 'Sources')]
  let sources = watchDirs.flatMap((d) => (d === path.join(root, 'Sources') ? swiftSources(d) : collectSwiftFiles(d)))
  sources = [...new Set(sources)].filter(isSourceFile).sort()
  if (!sources.length) {
    die(t('noSwiftFiles'))
  }

  const found = discoverEntry(sources, entryOpt || cfg?.entry)
  if (!found.type) {
    console.log(`${C.yellow}${t('entryNotFound')}${C.reset}，${t('detectedViews')}${found.candidates.join(', ') || t('none')}`)
    die(t('entryHintDev'))
  }
  log('entry', `${found.type}  ${C.dim}(${t('from')}${found.via})${C.reset}`)

  const platform = detectPlatform(root, sources)
  // macOS 项目：本机原生渲染、不缩放；只有 iOS/iPad 才套设备画布
  const defaultDevice = platform === 'iOS' ? 'iPhone 15 Pro' : t('deviceMac')
  log('device', `${platform}  ${C.dim}${t('deviceDefault', defaultDevice, t('deviceTip'))}${C.reset}`)

  const host = ensureHost({ verbose: true })
  fs.mkdirSync(hot, { recursive: true })
  const state = { gen: 0 }

  // 会话标记：既是「这个窗口属于哪个会话」的凭据，也是 sessions 命令的数据源。
  writeSessionMark(hot, {
    id: sessionId,
    pid: process.pid,
    project: path.basename(root),
    root,
    entry: found.type,
    startedAt: new Date().toISOString(),
  })
  log('session', `${sessionId}  ${C.dim}${t('sessionOwn')}${C.reset}`, C.green)

  // 用户工程自己的构建目录：解析第三方依赖的 .swiftmodule
  let userModules = []
  let userBin = ''
  const syncUserModules = () => {
    const r = run('swift', ['build', '-c', 'debug', ...buildArgs(), '--show-bin-path'], { cwd: root })
    if (!r.ok) return false
    userBin = r.out.trim()
    const mods = path.join(userBin, 'Modules')
    userModules = fs.existsSync(mods) ? [mods] : []
    return true
  }

  const buildDylib = (gen) => {
    const shim = path.join(hot, `__lp_shim_${gen}.swift`)
    fs.writeFileSync(shim, makeShim(found.type))
    const cleanedSources = sanitizeSources(sources, hot, gen)

    const tmp = path.join(hot, `tmp_${gen}.dylib`)
    const out = path.join(hot, `preview_${gen}.dylib`)
    const resources = discoverResources(root, sources)

    const a = [
      '-target', host.triple,
      '-sdk', host.sdk,
      '-swift-version', '5',
      '-Onone',
      '-I', path.join(host.bin, 'Modules'),   // PeekoKit（桥接契约）
      ...userModules.flatMap((m) => ['-I', m]), // 用户工程的第三方依赖
      '-emit-library',
      '-o', tmp,
      '-module-name', `LPPreview_${gen}`,
      '-Xlinker', '-undefined', '-Xlinker', 'dynamic_lookup',
      ...cleanedSources,
      ...resources,
      shim,
    ]

    const t0 = Date.now()
    const r = run('xcrun', ['swiftc', ...a])
    if (!r.ok) {
      fs.rmSync(tmp, { force: true })
      fs.rmSync(shim, { force: true })
      cleanupSanitized(hot, gen)
      const text = (r.err || r.out).trim()
      fs.writeFileSync(path.join(hot, 'last_error.txt'), `${text}\n`)
      printCompileError(t('compileFail', gen), text)
      return false
    }
    fs.renameSync(tmp, out)
    fs.rmSync(shim, { force: true })
    cleanupSanitized(hot, gen)
    fs.rmSync(path.join(hot, 'last_error.txt'), { force: true })
    prune(hot)
    log('hotswap', `${t('hotswapDone', gen)}  ${C.dim}${Date.now() - t0}ms${C.reset}`, C.green)
    return true
  }

  // 判断用户源码是否 import 了非系统模块（需要 swift build 解析的依赖）
  const thirdPartyImports = detectThirdPartyImports(sources)
  const buildUserProject = () => {
    if (!thirdPartyImports.length) {
      log('deps', t('depsNone'), C.dim)
      return true
    }
    log('deps', t('depsBuild', thirdPartyImports.join(', ')), C.cyan)
    const r = run('swift', ['build', '-c', 'debug', ...buildArgs()], { cwd: root })
    if (!r.ok) {
      // 非标准布局（Xcode 项目 / 散装源码）可能没有可构建的 SwiftPM target。
      // 只要源码不真的依赖第三方符号，跳过依赖构建仍可预览 —— 降级为警告。
      log('deps', t('depsSkip'), C.yellow)
      return true
    }
    return syncUserModules()
  }

  if (verify) {
    const finish = (code) => { cleanupSession(hot); process.exit(code) }
    if (!buildUserProject()) finish(1)
    if (!buildDylib(++state.gen)) finish(1)
    const exe = host.exe
    const r = run(exe, [], {
      cwd: root,
      env: { ...process.env, LP_SELFTEST: '1', LP_HOTRELOAD_DIR: hot, LP_PLATFORM: platform, LP_LANG: lang },
    })
    process.stdout.write(r.out)
    process.stderr.write(r.err)
    if (r.out.includes('LP_SELFTEST OK')) {
      log('verify', t('verifyOk'), C.green)
      finish(0)
    }
    log('verify', t('verifyFail'), C.red)
    finish(1)
  }

  if (!buildUserProject()) process.exit(1)
  if (!buildDylib(++state.gen)) {
    log('hint', t('firstFail'), C.yellow)
  }

  if (once) { cleanupSession(hot); process.exit(0) }

  // 启动宿主：把会话 ID / 标题传进去，多窗口可分辨
  const app = spawn(host.exe, [], {
    cwd: root,
    env: {
      ...process.env,
      LP_HOTRELOAD_DIR: hot,
      LP_SESSION_ID: sessionId,
      LP_SESSION_LABEL: `${path.basename(root)} · ${sessionId}`,
      LP_PLATFORM: platform,
      LP_LANG: lang,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  app.stdout.on('data', (d) => process.stdout.write(prefix(d)))
  app.stderr.on('data', (d) => process.stdout.write(prefix(d)))
  app.on('exit', (code) => {
    if (!stopping) {
      cleanupSession(hot)
      log('host', t('sessionExit', code, sessionId), C.yellow)
    }
  })

  console.log('')
  log('ready', t('readyTip', found.type), C.green)
  log('ready', t('readyCtrl'), C.dim)

  // 监听：配置指定的源码目录（默认 Sources/）变化走热替换；Package.swift 变化重建依赖
  const chokidar = await loadChokidar()
  const onChange = (p) => {
    if (!p.endsWith('.swift')) return
    schedule('dylib')
  }
  const onPackage = (p) => {
    if (path.basename(p) === 'Package.swift') schedule('rebuild')
  }
  let timer = null
  let busy = false
  let queued = null
  const schedule = (kind) => {
    clearTimeout(timer)
    timer = setTimeout(() => enqueue(kind), DEBOUNCE)
  }
  const enqueue = (kind) => {
    if (busy) { queued = kind === 'rebuild' ? 'rebuild' : queued || kind; return }
    busy = true
    try { handle(kind) } finally {
      busy = false
      if (queued) { const n = queued; queued = null; enqueue(n) }
    }
  }
  const handle = (kind) => {
    if (restartOnly) kind = 'rebuild'
    if (kind === 'rebuild') {
      log('rebuild', t('rebuild'), C.yellow)
      if (!buildUserProject()) return
    }
    buildDylib(++state.gen)
  }

  if (chokidar) {
    const opts = { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 } }
    chokidar.watch(watchDirs, opts).on('all', (_e, p) => onChange(p))
    chokidar.watch(path.join(root, 'Package.swift'), opts).on('all', (_e, p) => onPackage(p))
  } else {
    for (const d of watchDirs) {
      fs.watch(d, { recursive: true }, (_e, rel) => rel && onChange(path.join(d, rel)))
    }
    fs.watch(path.join(root, 'Package.swift'), () => schedule('rebuild'))
  }

  let stopping = false
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      stopping = true
      app.kill('SIGTERM')
      cleanupSession(hot)   // 只清理自己的会话，其他终端窗口不受影响
      log('exit', t('sessionStopped', sessionId), C.dim)
      process.exit(0)
    })
  }
}

function makeShim(entry) {
  return `// 由 peeko 自动生成
import SwiftUI
import PeekoKit

final class LPPreviewFactory: LPViewFactory {
    func makeView() -> AnyView { AnyView(${entry}()) }
}

@_cdecl("lp_make_factory")
public func lp_make_factory() -> UnsafeMutableRawPointer {
    Unmanaged.passRetained(LPPreviewFactory() as AnyObject).toOpaque()
}
`
}

function argValue(args, name) {
  const hit = args.find((a) => a.startsWith(`${name}=`))
  return hit ? hit.slice(name.length + 1) : undefined
}

const SYSTEM_MODULES = new Set([
  'SwiftUI', 'Swift', 'Foundation', 'AppKit', 'UIKit', 'Combine', 'CoreData',
  'CoreGraphics', 'QuartzCore', 'OSLog', 'UserNotifications', 'StoreKit',
  'Network', 'Swift Concurrency', 'Observation', 'SwiftCharts', 'Charts',
  'MapKit', 'Photos', 'AVFoundation', 'CoreLocation', 'Contacts', 'GameKit',
])
function detectThirdPartyImports(sources) {
  const set = new Set()
  for (const f of sources) {
    const text = fs.readFileSync(f, 'utf8')
    for (const m of text.matchAll(/^\s*import\s+(\w+)/gm)) {
      const mod = m[1]
      // PackageDescription 出现在 Package.swift（已排除）；预编译模块无需 build
      if (!SYSTEM_MODULES.has(mod) && mod !== 'PackageDescription') set.add(mod)
    }
  }
  return [...set]
}

function prune(hot) {
  const files = fs.readdirSync(hot)
    .filter((f) => /^preview_\d+\.dylib$/.test(f))
    .sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]))
  for (const f of files.slice(KEEP)) fs.rmSync(path.join(hot, f), { force: true })
}

function prefix(chunk) {
  return `${C.dim}[${t('previewTag')}]${C.reset} ${String(chunk).trimEnd()}`
}

async function loadChokidar() {
  try {
    const m = await import('chokidar')
    return m.default ?? m
  } catch {
    log('hint', t('noChokidar'), C.yellow)
    return null
  }
}
