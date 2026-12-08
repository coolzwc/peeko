// npx peekoo attach —— 在已有 SwiftUI 项目目录下就地接入。
// 不生成工程、不改源码、不往项目里写任何文件；配置只落在全局缓存。
import fs from 'node:fs'
import path from 'node:path'
import { C, log, die, preflightCLT, swiftSources, t } from './common.mjs'
import { detectLayout, collectSwiftFiles } from './layout.mjs'
import { discoverEntry } from './discover.mjs'
import { writeProjectConfig } from './project.mjs'
import { ensureHost } from './host.mjs'

export async function runAttach(args = []) {
  const root = process.cwd()
  const entryOpt = argValue(args, '--entry')
  const sourcesOpt = argValue(args, '--sources')
  const quiet = args.includes('--quiet')
  if (!quiet) preflightCLT()

  // 源码目录：--sources 优先；否则自动探测
  let layout
  if (sourcesOpt) {
    const dir = path.resolve(root, sourcesOpt)
    if (!fs.existsSync(dir)) die(t('sourcesMissing', dir))
    const files = swiftSources(dir)
    if (!files.length) die(t('sourcesNoSwift', dir))
    layout = { files, watchDirs: [dir], via: `--sources ${sourcesOpt}`, hasPackageSwift: fs.existsSync(path.join(root, 'Package.swift')) }
  } else {
    layout = detectLayout(root)
  }
  if (!layout) {
    die(t('noSwiftCwd'))
  }

  if (!quiet) {
    log('project', `${path.basename(root)}  ${C.dim}${layout.via}${C.reset}`, C.cyan)
    log('source', `${layout.files.length} ${t('swiftFiles')}`, C.dim)
  }

  const found = discoverEntry(layout.files, entryOpt)
  if (!found.type) {
    console.log(`${C.yellow}${t('entryNotFound')}${C.reset}，${t('detectedViews')}${found.candidates.join(', ') || t('none')}`)
    die(t('entryHintAttach'))
  }
  if (!quiet) log('entry', `${found.type}  ${C.dim}(${t('from')}${found.via})${C.reset}`, C.green)

  // 配置写入缓存，不动用户项目
  writeProjectConfig(root, {
    entry: found.type,
    watchDirs: layout.watchDirs,
    layout: layout.via,
    sourcesCount: layout.files.length,
    hasPackageSwift: layout.hasPackageSwift,
  })

  if (!quiet) {
    log('config', t('configWritten'), C.green)
    console.log(`  ${C.dim}~/.peeko/sessions/ ${t('zeroFiles')}${C.reset}`)
    console.log('')
    ensureHost({ verbose: true })
    console.log('')
    log('done', `${t('nextStep')} `, C.green)
    console.log(`  ${C.cyan}npx peekoo dev${C.reset}   # ${t('attachNextHint')}`)
  } else {
    ensureHost({ verbose: false })
  }
}

function argValue(args, name) {
  const hit = args.find((a) => a.startsWith(`${name}=`))
  return hit ? hit.slice(name.length + 1) : undefined
}
