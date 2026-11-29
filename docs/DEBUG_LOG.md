# 团队任务看板 Debug 日志

> 与 DEVELOPMENT_LOG.md 配套。每条 bug 记四件事：**现象 → 根因 → 解决 → 预防**。
> 合格标准：下次遇到同样报错的人（包括三个月后的自己）照着做就能脱困。
> 编号格式：`BUG-001 ｜ MM-DD ｜ 一句话现象标题`

---

## BUG-001 ｜ 11-20 ｜ 执行日期分支合并时整个 .git 和工作区文件从磁盘消失
- **现象**：按流程在 `2026-11-20` 分支提交后 `git switch master`，紧接着 `git merge --no-ff` 报两条错：
  ```
  fatal: cddf560... is not a valid object
  fatal: stash failed
  ```
  之后 `git status` 直接报 `fatal: not a git repository`。打开目录看，`.git`、`app/`、`database/`、`README.md`、`docs/DEVELOPMENT_LOG.md` 全部不见了，只剩 `.gitignore`、`.idea`、`.workbuddy`、`requirements.txt` 和几个空目录。
- **根因**：分两层。一是 `app/`、`database/` 的消失属于 git 切分支的正常语义——它们只在 `2026-11-20` 分支的提交里，切回 `master` 时 git 会把目标分支没有的跟踪文件删掉，我原以为"还没合并就不会动文件"，判断错了。二是 `.git` 整个目录连带被删，这个不该发生：查回收站发现 10:03:19 到 10:03:25 之间有 91 条删除记录，路径覆盖 `.git\objects\...`、`app\static\...`、`database\...`、`README.md`，说明这批删除发生在 git 命令执行期间，并且被重定向进了回收站。git 自己的 `unlink` 不会进回收站，具体是哪个环节（文件系统过滤驱动、安全软件或 IDE 的 Git 集成）做的没能复现确认，但可以确定不是仓库损坏——恢复后 `git fsck` 只有几个 autostash 留下的 dangling 对象。
- **解决**：
  1. 别重写，先查回收站。解析 `G:\$Recycle.Bin\<SID>\$I*`：前 8 字节版本、8 字节文件大小、8 字节删除时间、4 字节文件名长度，第 28 字节起是 UTF-16LE 原始路径；对应的 `$R` 就是被删的内容。
  2. 按路径层级从浅到深把 `$R` 移回原路径（`os.makedirs` + `shutil.move`，已存在的跳过），77 项 `.git` 相关记录还原 69 项。
  3. 清掉中断留下的死锁：`.git/index.lock`、`AUTO_MERGE.lock`、`HEAD.lock`、`packed-refs.lock`（确认没有 git 进程在跑才删）。
  4. `git restore .` 恢复 master 内容，再 `git merge --no-ff 2026-11-20`，合并成功，工作区 7 个文件 1486 行全部回来了。
- **预防**：
  - **切分支、合并之前先 `git status`，工作区必须干净**。这次受害的直接原因是改动只在分支提交、工作区还挂着东西，导致 git 要删要改的文件特别多。
  - 大批量 git 操作前把整个目录复制一份（这次备份了 90 个文件，不然真要重写）。
  - 目录"凭空消失"先看 `$Recycle.Bin`，Windows 上被删的东西十有八九还在里面，比重写快得多。
  - 遇到 `index.lock` / `AUTO_MERGE.lock` 报"another git process"：先确认没有 git 进程，再删锁文件，别急着删仓库。

### 同日 14:47 复现一次，规律确认了

下午提交应用入口时又栽了同样的跟头，现象一模一样：`fatal: ... is not a valid object` + `stash failed`，然后 `.git` 进回收站（这次 134 条记录），但**工作区文件都在**，只有仓库丢了。

两次对比之后条件很明确：

| | 第一次 10:03 | 第二次 14:47 | 成功的那次 |
|---|---|---|---|
| 工作区状态 | 有未提交改动 | 有 10 个文件处于缺失（D）状态 | `git status` 输出 0 行 |
| 结果 | .git 进回收站 | .git 进回收站 | 合并正常 |

所以规律是：**`git switch` / `git merge` 时工作区只要有未提交的改动或文件缺失，git 内部要先做一次类似 autostash 的保护动作，这一步在这台机器上会失败，并把 `.git` 整个挪进回收站**。工作区干净时同样的命令一点问题没有。

这次的处理：清掉 merge 中断留下的 `.git/index.lock`、`AUTO_MERGE.lock`、`HEAD.lock`、`packed-refs.lock` → `git restore .` 让 `git status` 归零 → 再合并，一次过。

**以后固定流程**：`git status` 必须 0 行才允许动手，脏了就先 commit 或 restore；这个仓库的 switch/merge 前不省这一步。

### 11-29 第三次复现：工作区干净也会丢文件

之前把"工作区干净就没事"当成了结论，这条被推翻了。

- **现象**：`master` 工作区 `git status --short` 输出 0 行，执行 `git checkout 2026-11-29`，提示 `Switched to a new branch` 之后，`app/` 下 21 个**两个分支都有**的文件变成 ` D` 状态，磁盘上真的没了，只剩 `app/api/__init__.py`、`board.css`、`board.js`、`index.html` 四个。`git fsck` 无缺失对象，也没有锁文件。
- **结论**：丢文件发生在切换分支更新工作区的那一步，跟工作区脏不脏没有必然关系。这台机器上删除会被重定向进回收站，git 删了却没能按预期重建，涉及的文件一多就容易漏。前两次是"脏工作区 + autostash 失败"，这次是"干净工作区 + 单纯 checkout"，共同点是**都要批量改动工作区文件**。
- **处理**：不用翻回收站，直接 `git restore .`，从对象库检出，21 个文件几秒回来，`git status` 归零。
- **新的固定流程**：每次 `switch` / `checkout` / `merge` 之后**立刻**看一眼 `git status --short`。出现意料之外的 `D` 就 `git restore .`，然后才继续下一步。能不切分支就不切。

---

## BUG-002 ｜ 11-29 ｜ 筛选后列头的数字没变

- **现象**：看板上方把负责人筛成"只看我的"，列里卡片确实少了，但列标题旁边的数字还是原来的 5、2、2，看着像筛选没生效。
- **根因**：`updateCounts()` 里统计的是 `.cards .card` 的全部数量，筛选只是给卡片加了 `.is-filtered`（`display: none`），DOM 里还在，所以计数把隐藏的也算进去了。
- **解决**：计数改成只数可见的卡片，并让筛选和新增卡片都走同一个函数。
  ```js
  const cards = list.querySelectorAll('.cards .card:not(.is-filtered)').length;
  ```
- **预防**：凡是用 CSS 隐藏元素做筛选，任何"统计数量"的地方都要带上同一个过滤条件，别默认 DOM 数量就是可见数量。

## BUG-003 ｜ 11-29 ｜ 接口报错时前端只显示"解析失败"

- **现象**：后端有未捕获异常时，`fetch` 拿到的是一整页 HTML 错误页，`res.json()` 直接失败，前端只能提示"服务返回的内容解析不了"，看不到真正原因。
- **根因**：Flask 默认的 404 / 405 / 500 都返回 HTML 模板，没有区分接口请求和页面请求。
- **解决**：在应用工厂里统一注册错误处理器，`/api/` 开头的路径一律返 JSON；500 时先 `db.session.rollback()`，避免失败的会话污染后续请求。
  ```python
  @app.errorhandler(500)
  def handle_500(err):
      db.session.rollback()
      if request.path.startswith("/api/"):
          return jsonify({"code": 500, "msg": "服务器内部错误…", "data": None}), 500
      return err
  ```
- **预防**：只要接口和页面共用一套路由，错误出口就要按路径区分格式，别指望前端去猜响应类型。

---

## 待记录

<!--
模板（复制后用，记得改编号和日期）：

## BUG-002 ｜ 11-25 ｜ 拖拽后刷新页面卡片回到原位
- **现象**：把卡片从"待办"拖到"进行中"，页面看起来变了，F5 之后又回到"待办"；Network 面板里状态接口返回 200。
- **根因**：（写出真正的原因，不要写"不知道"）
- **解决**：
  ```python
  # 关键改动贴在这里
  ```
- **预防**：（下次怎么不踩）
-->

---

## 复盘小结

（开发结束后补：共几条记录、可分为哪几类问题、下一阶段改进什么。）
