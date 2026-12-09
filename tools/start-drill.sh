#!/usr/bin/env bash
# 一键启动发布值班重定向演练环境：
#   1) 生成场景数据/静态页（如缺失）
#   2) 构建前端生产包（如 dist 缺失或用户要求重建：BUILD=1）
#   3) 启动本机样例跳转站  http://127.0.0.1:8123
#   4) 启动生产预览        http://127.0.0.1:4173  -> 打开 /redirect-batch
# 核验脚本见：node tools/verify/run-e2e.cjs（或 make verify）
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

node tools/build-scenario.mjs

if [[ "${BUILD:-0}" == "1" || ! -d frontend/dist ]]; then
  (cd frontend && npm run build)
fi

pkill -f "scenario/server.mjs" 2>/dev/null || true
pkill -f "vite/bin/vite.js preview" 2>/dev/null || true
sleep 0.3

node scenario/server.mjs > verification-sample-server.log 2>&1 &
SAMPLE_PID=$!
(cd frontend && node node_modules/vite/bin/vite.js preview --port 4173 --host 127.0.0.1 > ../verification-preview.log 2>&1) &
APP_PID=$!

cleanup() {
  kill "$SAMPLE_PID" "$APP_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "样例跳转站： http://127.0.0.1:8123/control/state"
echo "值班批量页： http://127.0.0.1:4173/redirect-batch"
echo "导航策略：   http://127.0.0.1:4173/nav"
echo "日志：       verification-sample-server.log / verification-preview.log"
echo "Ctrl-C 停止全部服务"
wait
