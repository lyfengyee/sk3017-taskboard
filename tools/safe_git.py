#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""安全提交 + 合并：一条 git 命令一步，绝不串联。

用法（在项目根目录）：
    .venv\\Scripts\\python.exe tools\\safe_git.py "feat: 做了什么"

背景
----
这台机器上 git 批量删改文件会被重定向进回收站，merge 中途被强杀就会丢
.git/objects（见 docs/DEBUG_LOG.md 的 BUG-001、BUG-005）。所以脚本只做三件事：

1. 每条 git 命令单独 subprocess 执行，带超时，失败立刻停，不往下走；
2. 提交前先把源码整个备份到 ../_backups/<时间戳>，出事了有东西可捞；
3. 只用 `reset --soft`，绝不用 `reset --hard`（后者会动工作区）。

流程
----
add → commit → branch -f 日期分支（只动指针）

注意：**不做 merge**。这台机器上 merge 需要批量更新工作区文件，
触发 .git 被删的概率很高（11-30 连挂两次），所以日期分支和 master
直接指向同一个提交，代价是历史里没有 merge 节点。
"""
import os
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKUP_ROOT = ROOT.parent / "_backups"
IGNORE = shutil.ignore_patterns(
    ".git", ".venv", ".idea", "__pycache__", "*.pyc", "_backups"
)


class GitError(RuntimeError):
    """git 命令失败或超时。"""


def git(*args, timeout=90):
    """跑一条 git 命令。失败抛 GitError，不做任何串联或重试。"""
    cmd = ["git", *args]
    try:
        res = subprocess.run(
            cmd, cwd=ROOT, capture_output=True, text=True, timeout=timeout
        )
    except subprocess.TimeoutExpired:
        raise GitError(f"命令超时（{timeout}s）：git {' '.join(args)}")
    if res.returncode != 0:
        detail = (res.stderr or res.stdout or "").strip()
        raise GitError(f"命令失败：git {' '.join(args)}\n{detail}")
    return (res.stdout or "").strip()


def check_worktree():
    dirty = git("status", "--porcelain")
    if not dirty:
        raise GitError("工作区没有改动，不需要提交")
    print(f"[1/6] 工作区有 {len(dirty.splitlines())} 处改动")


def prune_backups(keep=5):
    """只留最近几份备份，别让 _backups 越堆越大。"""
    if not BACKUP_ROOT.is_dir():
        return
    dirs = sorted(
        [d for d in BACKUP_ROOT.iterdir() if d.is_dir() and d.name.startswith("ClassDesign_")],
        key=lambda d: d.name,
    )
    for old in dirs[:-keep]:
        shutil.rmtree(old, ignore_errors=True)


def backup_source():
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    target = BACKUP_ROOT / f"ClassDesign_{stamp}"
    BACKUP_ROOT.mkdir(parents=True, exist_ok=True)
    shutil.copytree(ROOT, target, ignore=IGNORE, dirs_exist_ok=True)
    prune_backups()
    count = sum(len(files) for _, _, files in os.walk(target))
    print(f"[2/6] 源码已备份 → {target}（{count} 个文件，只留最近 5 份）")


def point_branch(branch):
    """把日期分支指向 HEAD：存在就挪，不存在就建。"""
    if git("branch", "--list", branch):
        git("branch", "-f", branch, "HEAD")
    else:
        git("branch", branch, "HEAD")


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    message = sys.argv[1]
    branch = datetime.now().strftime("%Y-%m-%d")

    try:
        check_worktree()
        backup_source()

        git("add", "-A")
        print("[3/6] 已暂存全部改动")

        git("commit", "-m", message)
        print(f"[4/6] 已提交：{git('log', '--oneline', '-1')}")

        point_branch(branch)
        print(f"[5/6] 日期分支 {branch} 已指向本次提交（只动指针，不切分支不合并）")
    except GitError as exc:
        print(f"\n[失败] {exc}")
        print("已停止，不继续往下执行。工作区没有被动过，修完问题可以重跑。")
        return 1

    left = git("status", "--porcelain")
    if left:
        print(f"[警告] 提交后工作区还有未提交改动：\n{left}")
        return 2

    print("[6/6] 完成，工作区干净。")
    print("历史里没有 merge 节点：这台机器上 merge 会把 .git 搞没，所以日期分支和 master 指向同一个提交。")
    print("推送等你发话：git push origin master 2026-xx-xx")
    return 0


if __name__ == "__main__":
    sys.exit(main())
