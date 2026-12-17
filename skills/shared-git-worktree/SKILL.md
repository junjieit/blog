---
name: shared-git-worktree
description: 同一个 Git 工作区里还有其他会话、代理或人在同时改代码时使用：只暂存并提交自己的改动（包括和别人混在同一个文件里的情况）、用独立 worktree 做基线和验证、不小心 stash 或覆盖了别人改动后的恢复，以及删 stash 或 worktree 前的核对。git status 里出现自己没改过的文件时先读。
date: 2026-12-17 17:30:00
tags: [Git, AI 协作]
categories: 工程实践
---

# 在共享工作区里安全地改代码、提交

**工作区里不属于你的改动，一行都不要动。** 别人的未提交改动没有备份：不要用 `stash`、`checkout -- <文件>`、`restore`、`reset --hard`、`clean`、`rebase` 或切换分支；不要用 `git add -A`、`git add .`、`commit -a`；要基线就另开 worktree，不要“先撤掉改动、构建、再恢复”。

## 步骤

1. **先盘点归属。** 动手前记下 `git status` 和 `git log -1`。对每个要提交的文件看 `git diff HEAD -- <文件>`，分清哪些块是自己的。拿不准时去问，或者通过跨会话消息和对方确认分工：谁改哪些文件、哪些块，谁先提交。
2. **基线和验证放进独立 worktree。**

   ```bash
   git worktree add --detach /tmp/<名字> HEAD
   ```

   - 构建需要的被忽略文件（`.env`、`local.properties` 之类）手动复制过去，但不要提交。
   - 在里面打基线包、跑测试；把自己的改动复制或重放过去，验证“只含自己改动”的版本。
   - 注意 `git reset --hard` 不会删除未跟踪文件，切换验证版本前先看 `git status`。
3. **暂存自己的改动。**
   - 整个文件都是自己的：`git add <文件>`。
   - 和别人混在同一个文件里：用“HEAD 版本 + 只有自己的改动”生成一份内容，直接写进索引，工作区文件不动：

     ```bash
     git show HEAD:<路径> > /tmp/own.txt   # 在这份副本上只重放自己的改动
     blob=$(git hash-object -w /tmp/own.txt)
     git update-index --cacheinfo 100644,$blob,<路径>
     ```

     也可以把 `git diff <路径>` 存成补丁，删掉别人的块，再 `git apply --cached`。
   - 一次改动要拆成多个提交，而某个文件两个提交都涉及时，用同样的方法给前一个提交写入中间版本。
4. **提交前核对。**
   - `git diff --cached --stat` 和 `git diff --cached` 里只有自己的内容。
   - 混合文件的暂存内容，和你在独立 worktree 里验证过的版本逐字节一致：`cmp` 或比较排序后的增删行。
   - `git log -1` 确认 HEAD 没被别人移动过。如果动过，在新 HEAD 上重新生成索引内容。
   - 用循环批量比较时，注意 zsh 默认不按空格拆分变量，`for f in $list` 会把整串当成一个路径，结果看起来“全部一致”。用数组，或放进 `bash -c '…'` 里跑。
5. **提交后核对，并通知对方。**
   - `git diff HEAD -- <混合文件>` 里应该只剩别人的块。
   - 告诉同时工作的会话：HEAD 已经前进到哪个提交，它暂存混合文件时要以新 HEAD 为基础。
6. **用提交本身验证。** 在独立 worktree 里检出刚提交的版本，跑分析和测试。中间提交也要单独检出验证，确保每个提交都能独立编译通过。

## 误操作后的恢复（例如不小心 stash 了）

1. 停下所有写操作。`git stash list` 确认 stash 还在。不要直接 `stash pop`：对方可能已经在被还原的文件上又写了新内容，pop 会冲突或覆盖。
2. 把工作区里当前的文件复制一份备份。
3. 对每个文件做三方合并：基线取 stash 的父提交，一边是 stash 里的版本，一边是工作区当前版本。

   ```bash
   git merge-file -p <当前版本> <基线版本> <stash 版本> > <合并结果>
   ```

   全部文件都能干净合并时才统一写回；有冲突的文件单独人工处理。写回前确认这期间文件没有再次被改动。
4. 先保留 stash 当备份，确认无误后再删。把经过告诉用户和对方。

## 清理

- **删 stash 前**：运行 `scripts/stash_landed.sh stash@{n}`，确认里面新增的每一行都已经在 HEAD 里。缺失的行要能逐条解释（例如后来有意替换掉的写法）；解释不了就不删。
- **删 worktree 前**：逐个文件确认它里面的改动已经包含在某个提交里（`cmp <文件> <(git show <提交>:<路径>)`），再 `git worktree remove --force <路径>` 和 `git worktree prune`。不要删别人建的 worktree。
