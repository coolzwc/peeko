// 探测用户项目的目标平台，用于宿主自动选默认预览设备。
// 依据：Package.swift 的 platforms 声明 + 源码里的 UIKit/AppKit 导入。
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {string} root 项目根目录
 * @param {string[]} sources 用户 .swift 源码文件列表
 * @returns {'macOS' | 'iOS' | 'unknown'}
 */
export function detectPlatform(root, sources) {
  // 1) Package.swift platforms
  const pkg = path.join(root, 'Package.swift')
  if (fs.existsSync(pkg)) {
    const text = fs.readFileSync(pkg, 'utf8')
    const hasIOS = /\.iOS\s*\(/.test(text)
    const hasMac = /\.macOS\s*\(/.test(text)
    if (hasIOS && !hasMac) return 'iOS'
    if (hasMac && !hasIOS) return 'macOS'
    // 两者都声明（跨平台）：继续看源码导入
  }

  // 2) 源码导入：UIKit → iOS；AppKit → macOS
  let ios = false
  let mac = false
  for (const f of sources) {
    let text = ''
    try { text = fs.readFileSync(f, 'utf8') } catch { continue }
    if (/^\s*import\s+UIKit\b/m.test(text)) ios = true
    if (/^\s*import\s+AppKit\b/m.test(text)) mac = true
  }
  if (ios && !mac) return 'iOS'
  if (mac && !ios) return 'macOS'

  return 'unknown'
}
