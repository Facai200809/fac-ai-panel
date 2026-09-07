#!/usr/bin/env bash
# =============================================================
# fac-ai-panel 前端发布脚本（专用于 Tencent 服务器，仅发布前端）
# 使用：在服务器项目目录执行  bash deploy/deploy.sh
#
# 流程：git 对齐远程 → 按 lock 补齐依赖 → yarn build → nginx 校验/重载
#
# 说明：
#   - 后端不动、.env 不动，本脚本只重建 dist 前端产物。
#   - `git reset --hard origin/main` 会放弃服务器上所有未提交的本地改动，
#     确保与远程完全一致（发布即远端版本）。若要保留本地改动请勿用本脚本。
#   - nginx root 直接指向 dist，build 就地覆盖即生效（index.html 不缓存 + assets 带 hash，
#     无缓存陈旧问题），reload 仅为保险。
# =============================================================

set -euo pipefail

APP_DIR="/root/workspace/web/fac-ai-panel"
REMOTE="origin"
BRANCH="main"

echo "==> [1/4] 对齐远程代码 (git fetch + reset --hard)"
git -C "$APP_DIR" fetch "$REMOTE"
git -C "$APP_DIR" reset --hard "$REMOTE/$BRANCH"

echo "==> [2/4] 按 lock 补齐依赖"
cd "$APP_DIR"
yarn install --frozen-lockfile

echo "==> [3/4] 构建前端 (tsc -b && vite build)"
yarn build

echo "==> [4/4] nginx 配置校验并重载"
nginx -t && nginx -s reload

echo "=================================================================="
echo "发布完成 ✅  访问 http://<服务器IP>:18537"
echo "  (如需定位页面：Ctrl+Shift+R 强刷，避免本地缓存旧 assets)"
echo "=================================================================="