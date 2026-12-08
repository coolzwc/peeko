// 编译预览 dylib 前清洗用户源码：
// 剥离 #Preview { ... } 块 —— 宿主本身就是预览画布，且 swiftc 单独编译
// 时找不到 PreviewsMacros 插件，保留会导致编译失败。
import fs from 'node:fs'
import path from 'node:path'

/**
 * 去掉源码里的 #Preview(...) { ... } 块，正确匹配嵌套花括号与字符串。
 */
export function stripPreviews(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('#Preview', i) && !isIdentifierChar(text[i - 1])) {
      let j = i + '#Preview'.length
      // 跳过到第一个 {（可能带 ("name") 之类参数）
      while (j < text.length && text[j] !== '{' && text[j] !== '\n') j++
      if (text[j] === '{') {
        const end = matchBrace(text, j)
        if (end > 0) {
          out += '\n' // 保留行结构，避免行号漂移太多
          i = end + 1
          continue
        }
      }
    }
    out += text[i]
    i++
  }
  return out
}

function isIdentifierChar(c) {
  return c && /[A-Za-z0-9_]/.test(c)
}

/** 从 text[open] 的 { 开始，返回匹配的 } 下标 */
function matchBrace(text, open) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; continue }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * 剥离 main.swift 的顶层启动语句。
 *
 * Swift 只允许 main.swift 出现顶层语句，但预览 dylib 里顶层语句必然报错
 * "statements are not allowed at the top level"。这些启动逻辑（如 CLI.run() /
 * XxxApp.main()）预览也用不到——宿主自己负责渲染。策略：逐行扫描，
 * 顶层声明（struct/class/func/let/var/import/@attr 等）原样保留（其他文件可能引用），
 * 顶层执行语句整行注释掉；多行语句块跟踪花括号深度，整体跳过。
 */
export function stripTopLevelStatements(text) {
  const lines = text.split('\n')
  const out = []
  let depth = 0        // 当前所在声明块的花括号深度
  let skipping = false // 正在跳过一个顶层语句块
  let skipDepth = 0

  for (const line of lines) {
    if (skipping) {
      skipDepth += braceDelta(line)
      if (skipDepth <= 0) { skipping = false; out.push('') }
      continue
    }
    const trimmed = line.trimStart()
    if (depth === 0) {
      if (/^import\b/.test(trimmed) || trimmed === '' || /^\/\//.test(trimmed)) {
        out.push(line)
        continue
      }
      if (isTopLevelDeclaration(trimmed)) {
        out.push(line)
        depth = Math.max(0, depth + braceDelta(line))
        continue
      }
      // 顶层执行语句：注释掉（保留行号，便于报错定位）
      out.push(`// [peeko] 预览时跳过顶层启动语句: ${line}`)
      const d = braceDelta(line)
      if (d > 0) { skipping = true; skipDepth = d }
    } else {
      out.push(line)
      depth = Math.max(0, depth + braceDelta(line))
    }
  }
  return out.join('\n')
}

/** 这一行是否是一个顶层声明的开头（需要保留） */
function isTopLevelDeclaration(trimmed) {
  // 修饰符 / 属性开头也可能引出声明；保守起见一律保留
  return /^(?:@|public\b|private\b|internal\b|fileprivate\b|open\b|final\b|static\b|class\b|struct\b|enum\b|protocol\b|extension\b|actor\b|func\b|typealias\b|let\b|var\b|init\b|deinit\b|subscript\b|associatedtype\b)/.test(trimmed)
}

/** 统计一行里净增加的花括号数（忽略字符串字面量与行注释） */
function braceDelta(line) {
  let d = 0
  let inStr = false
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inStr) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') { inStr = true; continue }
    if (c === '/' && line[i + 1] === '/') break
    if (c === '{') d++
    else if (c === '}') d--
  }
  return d
}

/**
 * 把源码复制到临时目录并清洗（剥离 #Preview；对 main.swift 剥离顶层启动语句），
 * 返回清洗后的文件路径列表。只有内容真的变化时才写新文件，否则复用原路径。
 */
export function sanitizeSources(sources, hotDir, gen) {
  const dir = path.join(hotDir, `src_${gen}`)
  fs.mkdirSync(dir, { recursive: true })
  return sources.map((src) => {
    const original = fs.readFileSync(src, 'utf8')
    let cleaned = stripPreviews(original)
    if (path.basename(src) === 'main.swift') cleaned = stripTopLevelStatements(cleaned)
    if (cleaned === original) return src
    // 用原相对路径的文件名，避免同名冲突时加 hash
    const base = path.basename(src, '.swift')
    const name = `${base}_lp_${gen}.swift`
    const dst = path.join(dir, name)
    fs.writeFileSync(dst, cleaned)
    return dst
  })
}

export function cleanupSanitized(hotDir, gen) {
  const dir = path.join(hotDir, `src_${gen}`)
  fs.rmSync(dir, { recursive: true, force: true })
}
