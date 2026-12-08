// 探测已有 SwiftUI 项目的源码布局。
// 支持 SwiftPM（Sources/）、Xcode 项目（源码在自定义目录）、散装 .swift 目录。
import fs from 'node:fs'
import path from 'node:path'
import { swiftSources } from './common.mjs'

// Package.swift 是清单文件，不是可预览源码
export const isSourceFile = (f) => path.basename(f).endsWith('.swift') && path.basename(f) !== 'Package.swift'

// 扫描时跳过的目录（构建产物 / 依赖 / 其他工具）
const IGNORE_DIRS = new Set([
  '.build', '.git', '.svn', 'node_modules', 'DerivedData', '.swiftpm',
  'Pods', 'Carthage', '.peeko', '.hotreload', 'Peeko', 'build', 'dist',
])

/** 递归收集 root 下所有 .swift，跳过构建/依赖目录 */
export function collectSwiftFiles(root, ignore = IGNORE_DIRS) {
  const out = []
  const walk = (d) => {
    let entries
    try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.') || ignore.has(e.name)) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (isSourceFile(p)) out.push(p)
    }
  }
  walk(root)
  return out.sort()
}

/**
 * 探测项目布局。
 * @returns {{files: string[], watchDirs: string[], via: string, hasPackageSwift: boolean} | null}
 */
export function detectLayout(root) {
  const hasPackageSwift = fs.existsSync(path.join(root, 'Package.swift'))

  // 1) 标准 SwiftPM：Sources/ 下有 .swift
  const sourcesDir = path.join(root, 'Sources')
  if (fs.existsSync(sourcesDir)) {
    const files = swiftSources(sourcesDir)
    if (files.length) {
      return { files, watchDirs: [sourcesDir], via: 'SwiftPM Sources/', hasPackageSwift }
    }
  }

  // 2) 全目录递归发现（Xcode 项目 / 散装源码）
  const files = collectSwiftFiles(root)
  if (!files.length) return null
  const common = commonAncestor(files.map((f) => path.dirname(f)))
  return {
    files,
    watchDirs: [common],
    via: `递归发现 ${files.length} 个 .swift 文件`,
    hasPackageSwift,
  }
}

/** 取一组目录的最深公共祖先 */
function commonAncestor(dirs) {
  if (!dirs.length) return ''
  let parts = dirs[0].split(path.sep)
  for (const d of dirs.slice(1)) {
    const p = d.split(path.sep)
    let i = 0
    while (i < parts.length && i < p.length && parts[i] === p[i]) i++
    parts = parts.slice(0, i)
    if (!parts.length) break
  }
  return parts.join(path.sep) || path.sep
}
