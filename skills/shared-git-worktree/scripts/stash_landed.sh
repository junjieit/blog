#!/usr/bin/env bash
# 用法：stash_landed.sh [stash 引用=stash@{0}] [对照的提交=HEAD]
# 删 stash 之前，检查它新增的每一行是否已经出现在对照提交里，按文件列出缺失行数和内容。
# 缺失的行要逐条解释（例如后来有意改掉的写法），解释不了就不要删。
# 只看新增行：stash 里删掉的行不检查；同一行文字在文件别处出现也算“已在”。
set -u
ref=${1:-stash@\{0\}}; head=${2:-HEAD}
base=$(git rev-parse "$ref^1") || exit 1
echo "stash 基线：$(git log --oneline -1 "$base")"
status=0
while IFS= read -r file; do
  if ! content=$(git show "$head:$file" 2>/dev/null); then
    echo "整个文件不在 $head：$file"; status=1; continue
  fi
  total=0; missing=()
  while IFS= read -r line; do
    total=$((total + 1))
    grep -qxF -- "$line" <<<"$content" || missing+=("$line")
  done < <(git diff "$base" "$ref" -- "$file" | grep '^+' | grep -v '^+++' | sed 's/^+//' | grep -v '^[[:space:]]*$')
  echo "${#missing[@]}/$total 行缺失  $file"
  for line in "${missing[@]}"; do echo "    | $line"; done
  [ ${#missing[@]} -gt 0 ] && status=1
done < <(git diff --name-only "$base" "$ref")
untracked=$(git show --name-only --format= "$ref^3" 2>/dev/null)
[ -n "$untracked" ] && { echo "stash 里还有未跟踪文件（需单独确认）："; echo "$untracked"; status=1; }
exit $status
