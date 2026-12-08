#!/bin/zsh
# 兼容旧入口：转发到 npx CLI。
#   ./run.sh init <dir>  生成干净 SwiftUI 工程
#   ./run.sh verify      无界面自检
#   ./run.sh dev         开发服务器（默认）
#   ./run.sh --help      查看帮助

set -e
HERE="$(cd "$(dirname "$0")" && pwd)"

case "$1" in
    init)     shift; exec node "$HERE/bin/lp.mjs" init "$@" ;;
    verify)   shift; exec node "$HERE/bin/lp.mjs" verify "$@" ;;
    dev)      shift; exec node "$HERE/bin/lp.mjs" dev "$@" ;;
    --help|-h|help) exec node "$HERE/bin/lp.mjs" --help ;;
    *)        exec node "$HERE/bin/lp.mjs" dev "$@" ;;
esac
