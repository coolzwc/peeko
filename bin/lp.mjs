#!/usr/bin/env node
// Peeko CLI —— npx peekoo <命令>
// 目标：不装 Xcode，npx 初始化干净 SwiftUI 工程，复制源码即预览。
import { runInit } from '../lib/init.mjs'
import { runAttach } from '../lib/attach.mjs'
import { runDev } from '../lib/dev.mjs'
import { runSessions } from '../lib/sessions.mjs'
import { C, t } from '../lib/common.mjs'

const [cmd, ...args] = process.argv.slice(2)

if (!cmd || ['-h', '--help', 'help'].includes(cmd)) {
  console.log(`Peeko —— ${t('helpTitle')}

${t('helpUsage')}
  ${C.cyan}npx peekoo attach${C.reset}          ⭐ ${t('helpAttach')}
  ${C.cyan}npx peekoo init <dir>${C.reset}     ${t('helpInit')}
  ${C.cyan}npx peekoo dev${C.reset}            ${t('helpDev')}
  ${C.cyan}npx peekoo sessions${C.reset}       ${t('helpSessions')}
  ${C.cyan}npx peekoo sessions --stop=ID${C.reset}  ${t('helpStop')}
  ${C.cyan}npx peekoo verify${C.reset}         ${t('helpVerify')}
  ${C.cyan}npx peekoo dev --session=NAME${C.reset}  ${t('helpSessionName')}
  ${C.cyan}npx peekoo dev --once${C.reset}     ${t('helpOnce')}
  ${C.cyan}npx peekoo dev --entry=ViewName${C.reset}  ${t('helpEntry')}
  ${C.cyan}npx peekoo attach --sources=<dir>${C.reset}  ${t('helpSources')}

${t('helpFlowTitle')}
  ${t('helpFlowExist')}
  ${t('helpFlowNew')}

${t('helpAttachNote')}

${t('helpPreflight')}
${t('helpNoXcode')}`)
  process.exit(0)
}

try {
  switch (cmd) {
    case 'init': await runInit(args); break
    case 'attach': await runAttach(args); break
    case 'dev': await runDev(args); break
    case 'sessions': await runSessions(args); break
    case 'verify': await runDev(['--verify', ...args]); break
    default:
      console.error(`${C.red}${t('unknownCmd')}${cmd}${C.reset}`)
      console.error(t('runHelpHint'))
      process.exit(1)
  }
} catch (e) {
  console.error(`${C.red}${C.bold}✖ ${t('internalError')} ${e.message}${C.reset}`)
  if (process.env.LP_DEBUG) console.error(e.stack)
  process.exit(1)
}
