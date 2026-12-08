// 宿主（预览窗口）的编译与缓存。
// init 时首次 swift build，之后复用缓存；源码变化时自动重编。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  cacheRoot, run, die, log, C, toolchainInfo, buildArgs, t,
} from './common.mjs'

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 构建产物与版本库不属于宿主源码：既不该进指纹（否则每次 build 都让缓存失效），
// 也不能复制（里面有指向目录的符号链接，如 .build/debug，会把 readFileSync 坑成 EISDIR）。
const IGNORE_DIRS = new Set(['.build', '.git'])

/** 宿主源码的指纹：内容变了才重编 */
export function hostFingerprint() {
  const swiftDir = path.join(PKG_ROOT, 'swift')
  const files = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (IGNORE_DIRS.has(e.name)) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) files.push(p)   // 跳过符号链接等特殊文件
    }
  }
  walk(swiftDir)
  const h = crypto.createHash('sha256')
  for (const f of files.sort()) {
    h.update(path.relative(swiftDir, f))
    h.update(fs.readFileSync(f))
  }
  return h.digest('hex').slice(0, 12)
}

export function hostCacheDir() {
  return path.join(cacheRoot(), 'host', hostFingerprint())
}

/**
 * 确保宿主已编译。返回 { exe, modules, bin, triple, sdk, cached }
 */
export function ensureHost({ force = false, verbose = true } = {}) {
  const dir = hostCacheDir()
  const marker = path.join(dir, '.built')
  const built = fs.existsSync(marker)

  if (built && !force) {
    if (verbose) log('host', `${t('hostReuse')} ${hostFingerprint()}`, C.dim)
    const info = toolchainInfo(dir, buildArgs())
    return { ...info, exe: appExecutable(dir, info.bin), cached: true }
  }

  fs.mkdirSync(dir, { recursive: true })
  // 复制宿主 SwiftPM 源码到缓存目录（不动 npm 包本身）
  copyDir(path.join(PKG_ROOT, 'swift'), dir)
  if (verbose) log('host', t('hostFirst'), C.cyan)

  const args = buildArgs()
  const r = run('swift', ['build', '-c', 'debug', ...args], { cwd: dir })
  if (!r.ok) {
    console.log((r.err || r.out).trim())
    die(t('hostFail'))
  }
  fs.writeFileSync(marker, new Date().toISOString())

  const info = toolchainInfo(dir, args)
  const rawExe = path.join(info.bin, 'PeekoHost')
  if (!fs.existsSync(rawExe)) die(`${t('hostExeMissing')}${rawExe}`)
  const exe = appExecutable(dir, info.bin)
  if (verbose) log('host', t('hostDone'), C.green)
  return { ...info, exe, cached: false }
}

/**
 * 把编译出的裸可执行文件包装成标准 .app bundle，返回 bundle 内的可执行文件。
 *
 * 为什么必须包一层 app：CLI 直接 spawn 裸可执行文件时，macOS 把它当命令行工具，
 * Dock 强制显示系统默认 exec 图标，代码里设的 NSApp.applicationIconImage 不会生效。
 * 放进 .app/Contents/MacOS/ 后，LaunchServices 才按 Info.plist 的
 * CFBundleIconFile 显示自定义图标（Dock / 窗口 / ⌘Tab 全部生效）。
 */
function appExecutable(cacheDir, binDir) {
  const appDir = path.join(cacheDir, 'PeekoHost.app')
  const contents = path.join(appDir, 'Contents')
  const macos = path.join(contents, 'MacOS')
  const resources = path.join(contents, 'Resources')
  const exe = path.join(macos, 'PeekoHost')
  const marker = path.join(appDir, '.built')

  // 已包装且构建产物未变则复用
  const rawExe = path.join(binDir, 'PeekoHost')
  if (fs.existsSync(marker) && fs.existsSync(exe)) {
    const built = fs.statSync(marker).mtimeMs
    if (built >= fs.statSync(rawExe).mtimeMs) return exe
  }

  fs.rmSync(appDir, { recursive: true, force: true })
  fs.mkdirSync(macos, { recursive: true })
  fs.mkdirSync(resources, { recursive: true })

  // 复制可执行文件（无本地 dylib 依赖，安全）
  fs.copyFileSync(rawExe, exe)
  fs.chmodSync(exe, 0o755)

  // SwiftPM 把资源打在 <bin>/PeekoHost_PeekoHost.bundle，整包复制到 .app 根，
  // Bundle.module 会先找 Bundle.main.bundleURL/PeekoHost_PeekoHost.bundle
  const resourceBundle = path.join(binDir, 'PeekoHost_PeekoHost.bundle')
  if (fs.existsSync(resourceBundle)) {
    fs.cpSync(resourceBundle, path.join(appDir, 'PeekoHost_PeekoHost.bundle'), { recursive: true })
  }

  // 图标副本放到 Contents/Resources（CFBundleIconFile 指这里）
  const icns = path.join(resourceBundle, 'Peeko.icns')
  if (fs.existsSync(icns)) fs.copyFileSync(icns, path.join(resources, 'Peeko.icns'))

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>PeekoHost</string>
  <key>CFBundleIdentifier</key><string>dev.peeko.host</string>
  <key>CFBundleName</key><string>Peeko</string>
  <key>CFBundleDisplayName</key><string>Peeko</string>
  <key>CFBundleIconFile</key><string>Peeko.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.2.0</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSUIElement</key><false/>
</dict>
</plist>
`
  fs.writeFileSync(path.join(contents, 'Info.plist'), plist)
  fs.writeFileSync(marker, new Date().toISOString())
  return exe
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true })
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(e.name)) continue
    const s = path.join(src, e.name)
    const d = path.join(dst, e.name)
    if (e.isDirectory()) copyDir(s, d)
    else if (e.isFile()) fs.copyFileSync(s, d)
  }
}
