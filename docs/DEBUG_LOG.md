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

## BUG-004 ｜ 11-30 ｜ 搜索框输入关键词，页面一点反应都没有

- **现象**：顶栏搜索框里敲"整理"，看板卡片、计划区、收件箱全都没变化，好像搜索功能根本没接上；控制台没有报错，也没有任何请求（本来就走纯前端过滤）。
- **根因**：搜索是复用原来的 `applyFilters` 实现的，但这个函数第一行有一句 `if (!filterAssignee && !filterPriority) return;`——它当初只为负责人、优先级两个下拉服务，两个下拉都没选值就直接退出。搜索接进来以后，用户只打字不选下拉，函数在第一行就返回了，后面的过滤逻辑一行都没执行。
- **解决**：删掉那句提前返回，改成分别判断"搜索有没有词"和"筛选有没有值"，两个都不生效时才全部显示。
  ```js
  const terms = searchTerms();
  const searching = terms.length > 0;
  const filtering = filterIsOn();
  const show = (!filtering || cardMatches(card)) && hitText(card, terms);
  ```
- **预防**：复用旧函数前先看它的守卫条件（early return）。那种"没有参数就直接退出"的写法，是为当初单一场景做的优化，接新功能时十有八九会把新逻辑挡在外面。

---

## BUG-005 ｜ 11-30 ｜ 合并时进程被强杀，.git/objects 整个进了回收站

- **现象**：`git merge --no-ff 2026-11-30` 执行到一半被 SIGTERM 杀掉，紧接着所有 git 命令报 `fatal: not a git repository`。目录里 `.git` 还在，但里面 `objects` 和 `refs` 都空了，`app/` 下也少了一批文件。
- **根因**：还是 BUG-001 那个老毛病——这台机器上 git 删文件会被重定向进回收站，merge 这种要批量改工作区和对象库的操作，中途被打断就留下半截状态。这次触发点是把 `git branch -f`、`git reset --hard`、`git merge` 串成一条命令执行，总耗时过了工具的超时阈值，被强杀在 merge 阶段。
- **解决**：
  1. 先查回收站。`G://$Recycle.Bin//<SID>//$I*` 解析出 18249 条记录，按原路径过滤出本项目的 4754 条（注意路径末尾带 `\x00`，`startswith` 会失配，改用子串判断），按目录深度从浅到深把 `$R` 移回原位，找回 2296 个文件。
  2. 但对象库只回来 226 个，`git fsck` 报一堆 `broken link`，`git ls-tree` 列到第 12 个文件就断。确认历史已经修不回来。
  3. 转而用远端重建：源码先整体备份（`ClassDesign_src_backup_1130`），把坏的 `.git` 移到 `_git_broken_1130`，`git init` 后 `git fetch` 拉回远端全部历史，`git update-ref refs/heads/master f958e1d` 让 HEAD 对齐远端，`git reset --mixed HEAD` 同步索引（**不能加 `--hard`，会把工作区冲掉**）。
  4. 回收站恢复时用旧副本覆盖了 6 个文件（`extensions.py` 少了 `unauthorized_handler`、`tasks.py` 少了 94 行），逐个用 `git checkout HEAD -- <文件>` 换回 11-29 的正确版本；11-30 的改动（模型、路由、模板、脚本、样式、文档）按原方案重新补了一遍。
  5. 重跑端到端：发送 → 收件箱 → 签收 → 看板出现 → 追踪显示已签收，全部通过，数据 8 条任务 / 0 条投递。
- **预防**：**git 命令一条一条执行，绝不串联**，尤其 `branch -f` + `reset --hard` + `merge` 这种组合；大批量操作前先把源码目录整个备份一份（这次备份救了命）；从回收站恢复之后一定要用 `git fsck` 和 `git ls-tree` 验证对象库完整，别以为文件回来了就没事。

---

## BUG-006 ｜ 11-30 ｜ 第三次：连只做提交的脚本也踩雷，最终放弃 merge

- **现象**：写好安全脚本 `tools/safe_git.py` 第一次实测，跑到一半整个进程被 SIGTERM 杀掉，紧接着 `.git` 又空了，`git status` 报 `not a git repository`。这是 11-30 第二次、当天第三次丢仓库。
- **根因**：脚本当时还是"commit → branch -f → reset --soft → merge --no-ff"的流程。真正的雷是**最后那个 merge**：它要把工作区从 master 的内容更新成合并结果，涉及批量删除/重写文件，而这台机器的删除会被重定向到回收站，`.git` 目录也在操作范围内，一断就整包消失。`add` / `commit` / `branch -f` 这几个只写对象和指针对文件系统很轻，单独跑都没事。
- **解决**：
  1. 恢复：用 `git clone` 重新拉一份干净的远端仓库（`ClassDesign_clone`），确认 `git fsck` 干净后，把工作区代码复制进去提交，再把这份健康的 `.git` 拷回项目目录。比起从回收站捞对象，clone 更快更可靠。
  2. 改流程：**彻底不做 merge**。脚本现在只做 add → commit → `branch -f <日期分支>`，日期分支和 master 指向同一个提交。代价是历史里看不到 merge 节点，换来的是不会再丢仓库。
- **预防**：
  - 这台机器上 `merge`、`checkout`、`reset --hard` 三个命令一律不用；只用 `add`、`commit`、`branch -f`、`status`、`log` 这类轻量操作；
  - 提交统一走 `tools/safe_git.py`，它每条命令单独执行、超时就停、提交前自动备份源码；
  - 仓库一旦坏了，最快的修法是从 Gitee 重新 clone，而不是跟回收站较劲；
  - 做完一段就推远端，那是唯一不会因为本地文件系统抽风而丢的副本。

---

## BUG-007 ｜ 11-30 ｜ 收件箱三点没反应，连带三个前端坑

- **现象**：点收件箱右上角的 `⋯` 完全没反应，"制作卡片""卡片追踪"只能从看板的 `⋯` 进去。另外制作卡片弹窗里没有附言输入框，收件箱却一直渲染"附言：…"。
- **根因（三个）**：
  1. 模板里收件箱那个按钮写的是 `<button class="icon-btn panel-menu">`，没有 id，JS 里也没有任何选择器能选到它，纯装饰。
  2. 把菜单浮层挪出面板、改成 `position: fixed` 时，`closePopover` 这个函数名和右上角用户菜单的关闭函数**重名**。JS 函数声明后者覆盖前者，点"制作卡片"时执行的是关用户菜单，浮层留在原地。
  3. `.task-form .field` 显式声明了 `display: block`，类选择器优先级高于 `hidden` 属性的 UA 样式 `display: none`，所以给字段加 `hidden` 藏不住（同样的坑之前在 `.tf-lock` 上踩过一次）。
- **另一个隐藏约束**：`.panel` 上有 `backdrop-filter: blur(10px)` 和 `overflow: hidden`。`backdrop-filter` 会为 `fixed` 子元素创建新的包含块，浮层会退化成相对面板定位并被裁掉，所以必须把浮层 DOM 挪到 body 层，光改 CSS 不够。
- **解决**：收件箱按钮补 `id="inbox-menu-btn"`；开关逻辑抽成 `togglePopover` / `closeBoardPopover`，两个按钮共用一份触发器数组；浮层整块搬到 `<script>` 之前（body 层），`position: fixed` 由 JS 按 `getBoundingClientRect()` 定位；补 `.task-form .field[hidden] { display: none; }`；发送模式下隐藏状态字段、显示附言字段。
- **预防**：新增全局函数前先 `grep function <名字>` 确认没有同名；给标签加 `hidden` 时先看它有没有显式 `display`，有就补一条 `[hidden]` 规则；把 `position: fixed` 的元素放进带 `transform` / `filter` / `backdrop-filter` 的容器前，先确认它是不是要相对视口定位。

---

## BUG-008 ｜ 11-30 ｜ 收件箱计数把待签收卡片漏掉了

- **现象**：王芳登录后收件箱里明明躺着一张待签收卡片，标题旁边的计数却显示 0，和右上角铃铛的红点数字对不上。
- **根因**：模板里计数写的是 `(incoming|length) + (inbox|length)`，服务端渲染出来是 1，没问题。但 `board.js` 末尾初始化时调用 `updateCounts()`，里面统计收件箱用的是 `querySelectorAll('.mini-card').length`——只数旧的"未分配负责人"卡片，待签收卡片的类是 `.send-card`，没被算进去，于是把服务端渲染的 1 覆盖成了 0。
- **解决**：选择器改成 `.mini-card, .send-card`。截图核对：收件箱计数、待签收小标签、铃铛红点三处现在都是 1。
- **预防**：给某块区域加了新的卡片类名之后，回头检查所有按类名做统计、筛选、遍历的地方，别只改渲染不管计数。

---

## BUG-009 ｜ 11-30 ｜ schema.sql 里少了 card_sends，从零建库会直接崩

- **现象**：核对建库脚本时发现 `database/schema.sql` 只有 `users`、`boards`、`board_members`、`tasks` 四张表，而代码里已经用到 `card_sends`。如果有人按 README 执行 `mysql < schema.sql` 再跑应用，登录、看板都正常，一制作卡片就报 `Table 'kanban.card_sends' doesn't exist`。
- **根因**：`card_sends` 表当时是直接在 MySQL 里手工 `CREATE TABLE` 建的，只改了 `models.py`，忘了把 DDL 落回 `schema.sql`。11-30 那次仓库事故恢复后，`schema.sql` 回到了 11-29 的版本，缺表这件事就一直没暴露——因为本地库里的表一直在，日常开发感觉不到。
- **解决**：把 `card_sends` 的建表语句补进 `schema.sql`（字段、索引、四个外键全部对齐 `SHOW CREATE TABLE` 的实际结构），`DROP TABLE` 顺序把 `card_sends` 放在最前；`seed.sql` 的清空顺序也补上 `DELETE FROM card_sends` 并重置自增。
- **验证方式**：不碰正式库。用脚本把 `schema.sql`、`seed.sql` 里的库名替换成 `kanban_verify`，在临时库上完整跑一遍建表 + 灌数据 → `SHOW TABLES` 五张表齐全、数据 3 用户 / 1 圈 / 3 成员 / 8 任务 → 再用 `DATABASE_URL` 环境变量指向临时库，跑通登录、看板、发卡、收件箱、签收、追踪整条链路 → 最后 `DROP DATABASE kanban_verify`，正式库一行没动。
- **预防**：凡是手写 SQL 直接改库的操作，当场就要同步回 `schema.sql`；每次改完数据层，拿一个临时库从零跑一遍，这是唯一能发现"本地能跑、换台机器就崩"的办法。

---

## BUG-010 ｜ 11-30 ｜ 圈子 ID 换类型时邀请码被截断，迁移脚本半途而废

- **现象**：多圈改造写了一次性迁移脚本，第一步把 `invite_code` 从 CHAR(8) 缩成 CHAR(6)，直接报 `pymysql.err.DataError: (1265, "Data truncated for column 'invite_code' at row 1")`。报错之后脚本里后面的语句全跟着失败，而 `boards.id` 已经变成了 `char(3)`、三个外键也已经删掉了，库卡在"新类型旧数据"的半新半旧状态，页面一打开就报错。
- **根因**：旧邀请码 `KANBAN26` 正好 8 位，MySQL 严格模式下缩列宽会直接拒绝并截断；而 `ALTER TABLE ... MODIFY` 是 DDL，MySQL 8 不能回滚，脚本前面 DROP FOREIGN KEY 那一步的改动已经生效了。也就是说"删外键 → 改类型 → 回填 → 重建外键"这串操作并不在同一个事务里，中间任何一步失败都不会自己退回去。
- **解决**：第二版脚本先把每行邀请码 UPDATE 成合法占位值（`T00000`、`T00001`），再缩列宽，最后统一分配正式邀请码；每一步执行前先查 `information_schema` 看当前状态，做过就跳过，脚本可以反复跑。
  ```python
  cur.execute(
      "SELECT DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS "
      "WHERE TABLE_SCHEMA = %s AND TABLE_NAME = 'boards' AND COLUMN_NAME = 'invite_code'",
      (DB,),
  )
  ```
- **预防**：改列宽 / 改类型前先 `SELECT MAX(LENGTH(col)) FROM 表` 看清最长值，别拿"我以为都很短"当依据；迁移脚本一律写成幂等的，每步先查当前状态再决定做不做；DDL 不能回滚，所以别把"删外键、改类型、回填数据"当成一个原子操作来设计，要按"断了能续跑"来写。

---

## BUG-011 ｜ 11-30 ｜ 头像菜单里的"圈子成员"点一下就消失

- **现象**：点右上角头像打开菜单 → 点"圈子成员"，成员浮层闪一下或者根本不出现，什么也看不到；而看板标题旁边那个 ⋯ 打开同一个成员浮层是正常的。
- **根因**：`board.js` 里给 `document` 挂了"点击浮层外面就关"的监听，判断顺序是 `if (!activePopover) return; if (activePopover.contains(e.target)) return; if (popoverAnchor && popoverAnchor.contains(e.target)) return; closeActivePopover();`。"圈子成员"按钮在头像浮层里、不在成员浮层里，`activePopover.contains(e.target)` 不成立，于是事件冒泡到 document 后立刻执行 `closeActivePopover()`，刚打开的成员浮层被自己关掉了。
- **解决**：在"圈子成员"按钮的 click 处理器最前面 `e.stopPropagation()`，并手动把头像浮层收起来（`userPopover.hidden = true`、`aria-expanded` 设回 false），再打开成员浮层。
  ```js
  e.stopPropagation();
  if (userPopover) userPopover.hidden = true;
  if (userBtn) userBtn.setAttribute('aria-expanded', 'false');
  togglePopover(boardPopover, boardMenuBtn);
  ```
- **验证方式**：用无头 Edge 开 remote debugging，通过 CDP 在真实页面里 `document.getElementById('up-members-btn').click()`，再读 `#board-popover.hidden` 为 false、成员列表 4 人、邀请码正常显示，确认不是"看起来能点"而已。
- **预防**：凡是在一个浮层里放"打开另一个浮层"的按钮，都要在它的 click 里 `stopPropagation()`；全局的"点外面关闭"监听永远比你以为的更早触发，写浮层嵌套时要先想清楚事件会冒到哪。

---

## BUG-012 ｜ 11-30 ｜ 预留字段和状态一直没入口，架子越堆越宽

- **现象**：清理项目时发现三处“写了但永远走不到”的东西：`users.email` 和 `boards.description` 两列在整个项目里没有任何一条读写；`card_sends.status` 的 `revoked`（已撤回）有枚举值、有 `status_label` 分支、有 `.track-badge.is-revoked` 样式，但没有任何接口会把它置成这个值。
- **根因**：这三处都是早期设计时“先留着，以后可能用得上”的产物。后面需求收敛——注册不收集邮箱、圈子只用名字区分、“撤回”功能最后没做——代码和建库脚本却一直没回头清理，于是 schema 比实现宽，看到的人容易误以为这些功能已经存在。
- **解决**：全仓 `grep email|revoked|description` 确认无引用后，三处一起删：`models.py` 去掉 `User.email`、`Board.description`、`CardSend.status` 的 `revoked` 分支；`schema.sql` 去掉两列、`card_sends.status` 改 `ENUM('pending','accepted')`；`seed.sql` 同步去掉对应的 INSERT 值。线上库先 `mysqldump` 备份，再 `ALTER TABLE users DROP COLUMN email`、`ALTER TABLE boards DROP COLUMN description`、`MODIFY status ENUM('pending','accepted')`，数据行数前后一致。
- **预防**：需求砍掉某个功能时，顺手把它的“预留字段/枚举值”一起删，别等半年后再回来考古；每次改 schema 都用临时库从零跑一遍 `schema.sql` + `seed.sql`，再 `grep` 一遍被删字段名的残留（`docs` 里的历史叙述可以留）。

---

## 待记录

<!--
模板（复制后用，记得改编号和日期）：

## BUG-0XX ｜ YYYY-MM-DD ｜ 一句话说清现象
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
