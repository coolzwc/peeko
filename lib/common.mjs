// Peeko CLI 共享工具
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

import { t } from './i18n.mjs'

export const C = {
  dim: '\x1b[2m', bold: '\x1b[1m', red: '\x1b[31m', green: '\x1b[32m',
  yellow: '\x1b[33m', cyan: '\x1b[36m', reset: '\x1b[0m',
}
const ts = () => new Date().toTimeString().slice(0, 8)
// tag 传 i18n key；词典里没有的 key 原样显示（兼容品牌名/临时文案）
const label = (k) => t(k)
export const log = (tag, msg, color = '') =>
  console.log(`${C.dim}${ts()}${C.reset} ${color}${label(tag).padEnd(9)}${C.reset} ${msg}`)
export { t }
export function die(msg) { log('error', msg, C.red); process.exit(1) }

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts })
  return {
    ok: !r.error && r.status === 0,
    code: r.status,
    out: r.stdout ?? '',
    err: r.stderr ?? '',
    error: r.error,
  }
}

export function printCompileError(title, text) {
  console.log(`${C.red}${C.bold}✖ ${title}${C.reset}`)
  const body = (text || '').trim()
  if (body) console.log(body.split('\n').map((l) => `  ${l}`).join('\n'))
}

/** 递归收集目录下所有 .swift 文件 */
export function swiftSources(dir) {
  if (!fs.existsSync(dir)) return []
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.swift')) out.push(p)
    }
  }
  walk(dir)
  return out.sort()
}

/** 缓存根目录：~/.peeko */
export function cacheRoot() {
  return process.env.LP_CACHE_DIR || path.join(os.homedir(), '.peeko')
}

/** 项目级目录（用项目绝对路径 hash 隔离多项目）。attach 配置存在这里。 */
export function sessionDir(projectRoot) {
  const hash = [...projectRoot].reduce((h, c) => ((h * 31 + c.charCodeAt(0)) >>> 0), 7).toString(36)
  return path.join(cacheRoot(), 'sessions', hash)
}

/**
 * 单次 dev 会话的交换目录 —— 每个终端/窗口一份，互不干扰。
 * 目录结构：~/.peeko/sessions/<项目hash>/runs/<会话id>/
 */
export function runSessionDir(projectRoot, sessionId) {
  return path.join(sessionDir(projectRoot), 'runs', sessionId)
}

/** 生成会话 ID：短、可读、跨终端唯一（6 位十六进制大写） */
export function newSessionId() {
  return crypto.randomBytes(3).toString('hex').toUpperCase()
}

/** 写入会话标记（供 sessions 命令与窗口标题使用） */
export function writeSessionMark(runDir, info) {
  fs.mkdirSync(runDir, { recursive: true })
  fs.writeFileSync(path.join(runDir, '.session'), JSON.stringify(info, null, 2) + '\n')
}

/** 清理单个会话目录（只删自己，不碰其他终端） */
export function cleanupSession(runDir) {
  fs.rmSync(runDir, { recursive: true, force: true })
}

/** 进程是否存活（pid 0 用 kill(pid, 0) 探测权限，不发送实际信号） */
export function isAlive(pid) {
  if (!pid || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

/**
 * 列出某项目下所有运行中的会话，并顺带清理已退出进程的残留标记。
 * 清理是必要的：cleanupSession 只在 SIGINT/SIGTERM 时调用，
 * 进程被强杀或崩溃后 .session 会一直留着，导致 sessions 列表越积越多。
 */
export function listRunSessions(projectRoot) {
  const runs = path.join(sessionDir(projectRoot), 'runs')
  if (!fs.existsSync(runs)) return []
  const out = []
  for (const e of fs.readdirSync(runs, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const dir = path.join(runs, e.name)
    const mark = path.join(dir, '.session')
    if (!fs.existsSync(mark)) continue
    let s
    try {
      s = JSON.parse(fs.readFileSync(mark, 'utf8'))
    } catch {
      fs.rmSync(dir, { recursive: true, force: true })   // 损坏标记也清掉
      continue
    }
    if (!isAlive(s.pid)) {
      fs.rmSync(dir, { recursive: true, force: true })
      continue
    }
    out.push(s)
  }
  return out
}

/**
 * SwiftPM 构建参数。
 * 默认带 --disable-sandbox：部分执行环境（如 IDE 内置终端）无法嵌套 sandbox-exec，
 * 不带会在编译 manifest 阶段报 sandbox_apply: Operation not permitted。
 * 该参数仅影响构建沙箱，不影响产物；LP_BUILD_ARGS 可追加其它参数。
 */
export function buildArgs(extra = []) {
  return [...extra, '--disable-sandbox', ...(process.env.LP_BUILD_ARGS ?? '').split(' ').filter(Boolean)]
}

export function toolchainInfo(packageDir, args = []) {
  const sdk = run('xcrun', ['--show-sdk-path'])
  if (!sdk.ok) die(t('xcrunMissing'))
  const bin = run('swift', ['build', '-c', 'debug', '--show-bin-path', ...args], { cwd: packageDir })
  if (!bin.ok) die(`${t('binPathFail')}${bin.err || bin.out}`)
  const binPath = bin.out.trim()
  let triple = ''
  const yaml = path.join(packageDir, '.build', 'debug.yaml')
  if (fs.existsSync(yaml)) {
    const hit = fs.readFileSync(yaml, 'utf8').match(/-((?:x86_64|arm64)-apple-macosx[\d.]+)-debug/)
    if (hit) triple = hit[1]
  }
  if (!triple) triple = `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`
  return { sdk: sdk.out.trim(), bin: binPath, triple }
}

export function preflightCLT() {
  for (const cmd of ['swift', 'xcrun']) {
    const r = run(cmd, ['--version'])
    if (r.error || r.code !== 0) die(t('preflightMissing', cmd))
  }
}
