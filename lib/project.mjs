// 项目级 Peeko 配置：只写在全局缓存（~/.peeko/sessions/<项目hash>/），
// 用户项目目录里不落任何文件 —— 这是「attach 不改工程」的关键。
import fs from 'node:fs'
import path from 'node:path'
import { sessionDir } from './common.mjs'

const CONFIG_NAME = 'project.json'

export function projectConfigPath(root) {
  return path.join(sessionDir(root), CONFIG_NAME)
}

export function readProjectConfig(root) {
  const p = projectConfigPath(root)
  if (!fs.existsSync(p)) return null
  try {
    const cfg = JSON.parse(fs.readFileSync(p, 'utf8'))
    return cfg && typeof cfg === 'object' ? cfg : null
  } catch {
    return null
  }
}

export function writeProjectConfig(root, cfg) {
  const p = projectConfigPath(root)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify({
    version: 1,
    root,
    attachedAt: new Date().toISOString(),
    ...cfg,
  }, null, 2) + '\n')
  return p
}

export function removeProjectConfig(root) {
  fs.rmSync(projectConfigPath(root), { force: true })
}
