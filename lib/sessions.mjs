// npx peekoo sessions —— 查看当前项目所有运行中的预览会话（多终端窗口）。
import fs from 'node:fs'
import path from 'node:path'
import {
  C, log, die, cacheRoot, listRunSessions, cleanupSession, runSessionDir, isAlive, t,
} from './common.mjs'

export async function runSessions(args = []) {
  const root = process.cwd()
  const stopId = args.find((a) => a.startsWith('--stop='))?.slice('--stop='.length)
  const all = args.includes('--all')
  const sessions = listRunSessions(root)

  if (stopId) {
    const hit = sessions.find((s) => s.id === stopId)
    if (!hit) die(t('sessionsNotFound', stopId))
    if (isAlive(hit.pid)) {
      try { process.kill(hit.pid, 'SIGTERM') } catch { /* 已退出 */ }
    }
    cleanupSession(runSessionDir(root, stopId))
    log('stop', t('sessionsStopped', stopId), C.green)
    return
  }

  if (!all) {
    // 只显示当前项目；--all 显示全部项目
    showSessions(sessions)
    return
  }

  // --all：缓存结构为 <cache>/sessions/<项目hash>/runs/<会话id>/.session
  // 从 sessions 根扫所有项目；复用 listRunSessions 做存活过滤与残留清理。
  const sessionsRoot = path.join(cacheRoot(), 'sessions')
  const every = []
  if (fs.existsSync(sessionsRoot)) {
    for (const proj of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
      if (!proj.isDirectory()) continue
      const projectHashDir = path.join(sessionsRoot, proj.name)
      // 按 .session 里记录的 root 还原项目路径，交给 listRunSessions 统一处理
      const runs = path.join(projectHashDir, 'runs')
      if (!fs.existsSync(runs)) continue
      for (const e of fs.readdirSync(runs, { withFileTypes: true })) {
        if (!e.isDirectory()) continue
        const dir = path.join(runs, e.name)
        const mark = path.join(dir, '.session')
        if (!fs.existsSync(mark)) continue
        let s
        try { s = JSON.parse(fs.readFileSync(mark, 'utf8')) } catch {
          fs.rmSync(dir, { recursive: true, force: true })
          continue
        }
        if (!isAlive(s.pid)) {
          fs.rmSync(dir, { recursive: true, force: true })
          continue
        }
        every.push(s)
      }
    }
  }
  showSessions(every)
}

function showSessions(sessions) {
  if (!sessions.length) {
    log('session', t('sessionsNone'), C.dim)
    console.log(`  ${C.dim}${t('sessionsHint')}${C.reset}`)
    return
  }
  console.log(`${C.cyan}${C.bold}${t('sessionsTitle', sessions.length)}${C.reset}\n`)
  for (const s of sessions) {
    const alive = isAlive(s.pid)
    console.log(`  ${alive ? C.green : C.yellow}●${C.reset} ${C.bold}${s.id}${C.reset}  ${s.project}${C.dim} · ${t('entryLabel')} ${s.entry || '?'} · PID ${s.pid}${s.startedAt ? ' · ' + s.startedAt.slice(11, 19) : ''}${C.reset}${alive ? '' : '  ' + C.yellow + t('exited') + C.reset}`)
  }
  console.log(`\n  ${C.dim}${t('sessionsStopHint')}${C.reset}`)
}
