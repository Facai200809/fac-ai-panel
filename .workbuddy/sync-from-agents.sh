#!/usr/bin/env bash
#
# sync-from-agents.sh —— 把上游 .agents/ 镜像到 .workbuddy/，并按 WorkBuddy 目录/格式约定做适配。
#
# 用法:
#   ./.workbuddy/sync-from-agents.sh            # 预演（dry-run），只显示将变更的文件
#   ./.workbuddy/sync-from-agents.sh --apply    # 实际写入
#
# 适配动作（WorkBuddy 侧特有）:
#   1) `skills/semi-ui-skills/` → `skills/semi-design-guide/`
#      —— WorkBuddy / Anthropic 约定：目录名 == frontmatter 的 `name`
#   2) 副本内文本文件的 `.agents` 路径引用一律改写为 `.workbuddy`
#      —— 否则副本里的命令与模板会指回上游目录
#
# 不参与同步（视为 .workbuddy 私有）:
#   AGENTS.md            WorkBuddy 版索引，手工维护（内容与 .agents/AGENTS.md 不同）
#   memory/              会话工作记忆
#   sync-from-agents.sh  本脚本自身
#
# 确定性：源不变时，最终产物完全一致。
#   注意步骤 [1] 的 rsync 会报告上一轮步骤 [3] 改写过的文件「有差异」——这是预期的：
#   它先把副本还原成上游原文，再由步骤 [3] 重新改写一遍。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/.agents"
DST="$ROOT/.workbuddy"

APPLY=0
case "${1:-}" in
  --apply) APPLY=1 ;;
  ""|--dry-run) APPLY=0 ;;
  -h|--help) LC_ALL=C sed -n '2,20p' "${BASH_SOURCE[0]}" | LC_ALL=C sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "未知参数: $1（可用: --apply / --dry-run）" >&2; exit 1 ;;
esac

if [[ ! -d "$SRC" ]]; then
  echo "错误: 上游目录不存在: $SRC" >&2
  exit 1
fi
mkdir -p "$DST"

# 用普通字符串而非数组：macOS 自带 bash 3.2 下 `"${ARR[@]}"` 配合 `set -u`
# 在数组为空时会报 unbound variable。此处模式与路径都不含空格，词分割是安全的。
RSYNC_FLAGS="-a --delete --itemize-changes"
(( APPLY == 0 )) && RSYNC_FLAGS="$RSYNC_FLAGS -n"

# 注意：semi-ui-skills 与 semi-design-guide 都排除在外，
# 避免 --delete 把「已改名的目标目录」当多余文件删掉；改名由步骤 [2] 单独完成。
EXCLUDES="--exclude /AGENTS.md --exclude /memory/ --exclude /sync-from-agents.sh \
--exclude /skills/semi-ui-skills/ --exclude /skills/semi-design-guide/"

echo "[1/3] 镜像 $SRC/ → $DST/  （除 AGENTS.md / memory / 本脚本 / semi-ui-skills）"
rsync $RSYNC_FLAGS $EXCLUDES "$SRC/" "$DST/"

echo
echo "[2/3] skills/semi-ui-skills/ → skills/semi-design-guide/"
if [[ -d "$SRC/skills/semi-ui-skills" ]]; then
  rsync $RSYNC_FLAGS "$SRC/skills/semi-ui-skills/" "$DST/skills/semi-design-guide/"
else
  echo "  （上游无 skills/semi-ui-skills/，跳过）"
fi

echo
echo "[3/3] 副本内 \`.agents\` 路径引用 → \`.workbuddy\`"
if (( APPLY == 0 )); then
  echo "  （预演：将扫描文本文件并改写；--apply 时逐个文件报告）"
else
  changed=0
  while IFS= read -r -d '' f; do
    # 注意：grep 无匹配时返回 1，配合 `set -e` + `pipefail` 会让赋值语句直接中断脚本，
    # 因此这里显式吞掉退出码。
    n=$(LC_ALL=C grep -o '\.agents' "$f" 2>/dev/null | wc -l | tr -d ' ') || true
    n=${n:-0}
    if [[ "$n" -eq 0 ]]; then continue; fi
    # 刻意不用 `sed -i`：BSD sed 需要 `-i ''`，GNU/toybox sed 的 `-i` 却接收零参数，
    # 本机 PATH 里的 sed 还是 WorkBuddy 打包的 toybox shim —— 用临时文件 + `cat > f`
    # 回写，既跨实现一致，又能保留原文件的 inode 与权限位。
    tmp="$(mktemp)"
    LC_ALL=C sed 's/\.agents/.workbuddy/g' "$f" > "$tmp"
    cat "$tmp" > "$f"
    rm -f "$tmp"
    printf '  %-70s %s 处\n' "${f#"$ROOT"/}" "$n"
    changed=$(( changed + n ))
  done < <(find "$DST" -type f \
             \( -name '*.md' -o -name '*.yaml' -o -name '*.yml' -o -name '*.tmpl' -o -name '*.py' \) \
             ! -name 'AGENTS.md' ! -path "$DST/memory/*" -print0)
  echo "  共改写 $changed 处"
fi

echo
if (( APPLY == 0 )); then
  echo "预演结束（未写入）。加 --apply 实际执行。"
  echo "rsync 前缀：>f 内容变更 / cd 新建目录 / *deleting 删除多余文件。"
else
  echo "完成。建议验证："
  echo "  python3 .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast"
fi
