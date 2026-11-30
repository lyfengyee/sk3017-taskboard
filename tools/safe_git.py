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
add → commit → branch -f 日期分支 → reset --soft HEAD~1 → merge --no-ff 日期分支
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
    print(f"[1/7] 工作区有 {len(dirty.splitlines())} 处改动")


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
    print(f"[2/7] 源码已备份 → {target}（{count} 个文件，只留最近 5 份）")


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
        print("[3/7] 已暂存全部改动")

        git("commit", "-m", message)
        print(f"[4/7] 已提交：{git('log', '--oneline', '-1')}")

        point_branch(branch)
        print(f"[5/7] 日期分支 {branch} 指向本次提交")

        git("reset", "--soft", "HEAD~1")
        print("[6/7] master 回退到合并前（--soft，工作区没动）")

        git("merge", "--no-ff", branch, "-m", f"merge: {branch} {message}")
        print(f"[7/7] 已合并：{git('log', '--oneline', '-1')}")
    except GitError as exc:
        print(f"\n[失败] {exc}")
        print(
            "已停止，不继续往下执行。\n"
            f"如果卡在 merge 阶段，先看 `git status`："
            f"能修就修，修不了用 `git merge --abort` 退回，再重跑。"
        )
        return 1

    left = git("status", "--porcelain")
    if left:
        print(f"[警告] 合并后工作区还有未提交改动：\n{left}")
        return 2

    print("完成，工作区干净。推送等你发话：git push origin master")
    return 0


if __name__ == "__main__":
    sys.exit(main())
