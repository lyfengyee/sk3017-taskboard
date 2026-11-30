课程设计选题：题目四-团队任务看板（类 Trello 迷你版）

# SK3017 课程设计 · 团队任务看板（Trello 迷你版）

基于 Flask + MySQL + Ajax 的任务看板应用。看板分"待办 / 进行中 / 已完成"三列，任务卡片可拖拽跨列移动并即时持久化；所有增删改走 Ajax，不整页刷新；接口做登录态校验，未登录返回 401。

- 选题路线：路线 B（题库选题 + AI Coding）
- 考察侧重：Ajax 交互、状态流转、多人协作
- 开发周期：20~25 小时

## 技术栈

| 层次 | 选型 |
|---|---|
| 后端 | Flask、Flask-SQLAlchemy、Flask-Login |
| 数据库 | MySQL 8.0（PyMySQL 驱动） |
| 前端 | Jinja2 模板 + 原生 JS（fetch / Ajax）+ 原生 Drag & Drop API |
| 拖拽 | 原生 HTML5 Drag & Drop（不引第三方库） |

## 目录结构

```
ClassDesign/
├── README.md                  # 本文件：简介 + 运行说明 + 测试账号
├── requirements.txt           # Python 依赖清单
├── app/                       # 源码
│   ├── __init__.py            # 应用工厂 create_app()
│   ├── config.py              # 配置（数据库 URI、SECRET_KEY）
│   ├── extensions.py          # db / login_manager 等扩展实例
│   ├── models.py              # 五个模型：User / Board / BoardMember / Task / CardSend
│   ├── board_scope.py         # 当前协作圈：从 session 读、切换、新建
│   ├── auth/                  # 登录、注册、登出
│   ├── board/                 # 看板页面路由
│   ├── api/                   # Ajax 接口（任务 CRUD、拖拽状态流转）
│   ├── static/                # css / js
│   └── templates/             # 页面模板
├── tools/
│   └── safe_git.py            # 统一提交脚本（用法见文末"提交约定"）
├── database/
│   ├── schema.sql             # 建库建表（可重复执行）
│   └── seed.sql               # 测试数据（可重复执行）
├── docs/
│   ├── SK3017课程设计报告（学生填写模板）.docx
│   ├── DEVELOPMENT_LOG.md     # 开发日志（必交）
│   ├── DEBUG_LOG.md           # Debug 日志（必交）
│   └── AI协作记录.md           # AI 提示词与采纳过程（路线 B 必交）
└── screenshots/               # 功能演示截图 / 演示视频链接
```

## 运行说明

### 1. 数据库（可重复执行）

```bash
# schema.sql 里自带 CREATE DATABASE 与 USE，不用手工先建库
mysql -u root -p --default-character-set=utf8mb4 < database/schema.sql
mysql -u root -p --default-character-set=utf8mb4 kanban < database/seed.sql
```

建出来的是 `kanban` 库，五张表：`users`、`boards`、`board_members`、`tasks`、`card_sends`。

- `users`：`id` 是 4 位用户 ID（1000-9999），也是唯一标识；`username` 允许重名，只建普通索引不建唯一索引。
- `boards`：协作圈。`id` 是 3 位大写字母（如 `FJH`），与 4 位数字用户 ID 区分开，创建圈子时由应用层随机生成并查重；`invite_code` 是 6 位邀请码（大小写字母 + 数字混合，如 `i57ltu`），忽略大小写唯一，成员靠它加入。**一个人可以加入多个圈子**，当前在哪个圈记在 Flask session 的 `board_id` 里，页面右上角头像菜单里切换。
- `board_members`：`(board_id, user_id)` 复合主键，圈与用户的多对多关系，`role` 区分 owner 和 member。
- `tasks`：`status` 取 `todo` / `doing` / `done`，`priority` 取 `high` / `medium` / `low`，`sort_order` 控制同列内顺序（拖拽改的就是它）。`board_id` 同样是 3 位字母圈 ID。
- `card_sends`：卡片投递记录。`status` 取 `pending` / `accepted` / `revoked`，只要还有 `pending`，对应卡片就不进看板列、只出现在接收人收件箱；签收后变 `accepted` 才进看板。`note` 是发送人留的附言。

> **库已经存在、只缺某张表怎么办**：`schema.sql` 开头是 `DROP TABLE`，整份重跑会清空数据。升级已有库时，从脚本里单独复制缺少的那段 `CREATE TABLE` 执行即可，例如 11-30 新增的 `card_sends`。

### 2. 前端原型预览（无需 Python 依赖）

```bash
python -m http.server 8123 --directory app
# 浏览器打开 http://127.0.0.1:8123/templates/board/index.html
```

页面引用的是 `/static/...` 绝对路径，必须走 http 访问，直接双击 html 会丢样式。Flask 跑起来之后直接用 `/login`、`/board` 即可，这节只是没有 Python 环境时的备用预览方式。

### 3. 启动应用（已可用）

```bash
# 首次：建虚拟环境并装依赖
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

# 每次启动
python app.py
# 浏览器打开 http://127.0.0.1:5000
```

入口 `app.py` 调用 `app/__init__.py` 里的应用工厂 `create_app()`。当前路由：

| 路径 | 说明 |
|---|---|
| `/` | 入口，暂时直接跳到 `/board`，接上登录后改成先跳登录页 |
| `/login` | 登录页 |
| `/register` | 注册页 |
| `/board` | 看板页 |
| `/healthz` | 探活，返回 `{"code":0,"msg":"ok"}`，不碰数据库 |

数据库连接默认 `root:123456@127.0.0.1:3306/kanban`，可用环境变量 `DATABASE_URL` 覆盖；`SECRET_KEY` 同理。

## 测试账号

| id | 用户名 | 密码 | 说明 |
|---|---|---|---|
| 1001 | 李明 | `kanban01` | 协作圈 owner，任务负责人之一 |
| 1002 | 李明 | `kanban02` | 与 1001 重名，用来验证重名账号的登录 |
| 1003 | 王芳 | `wang2026` | 在"团队任务看板"是 member，在"课设讨论组"是 owner，用来验证两种权限 |

- 用户 ID 固定 4 位（1000-9999），注册时生成；**用户名允许重名**，界面统一显示成 `用户名#id`，例如 `李明#1001`。
- 密码规则：8 位，必须同时包含字母和数字。
- 登录时按用户名查出所有候选账号，再逐个校验密码，命中哪个就是哪个。

seed 里有两个圈子，正好用来验证"一人多圈"和两种权限：

| 圈子 | 圈子 ID | 邀请码 | 圈主 | 成员 |
|---|---|---|---|---|
| 团队任务看板 | `FJH` | `i57ltu` | 李明#1001 | 李明#1001、李明#1002、王芳#1003 |
| 课设讨论组 | `STD` | `Stu7pR` | 王芳#1003 | 王芳#1003、李明#1001 |

两个账号都同时属于两个圈：登录后点头像 → 在"我的圈子"里切换；新注册的账号一个圈都没有，页面上会提示输邀请码加入。圈主可以在同一个浮层里改圈名、看邀请码、点"圈子成员"增删成员。邀请码不区分大小写，`I57LTU` 和 `i57ltu` 都能用。

## 功能清单

| 模块 | 功能 | 状态 |
|---|---|---|
| 数据库 | 五张表 + 测试数据 | 已完成（`card_sends` 是卡片投递记录，11-30 加） |
| 应用入口 | `app.py` + 应用工厂 + 蓝图路由 | 已完成（`python app.py` 可访问） |
| 界面 | 三栏布局、深色主题、面板显隐开关 | 静态原型完成 |
| 认证 | 注册 / 登录 / 登出，未登录接口返回 401 | 已完成（含密码规则、重名登录、用户名#id 展示） |
| 看板 | 三列展示（待办 / 进行中 / 已完成） | 已完成（渲染库内真实任务，按截止日期分组） |
| 任务 | 新建、编辑、删除（Ajax） | 已完成（弹窗表单，保存不刷新页面） |
| 批量管理 | 列头 ⋯ 进入批量模式，勾选卡片后批量删除 | 已完成（越权或已不存在的任务跳过并在提示里说明） |
| 协作圈 | 头像菜单是主入口：成员名单、加人 / 踢人、邀请码、改圈名都在这里 | 已完成（入口从看板 ⋯ 挪到右上角头像，圈主点"圈子成员"增删；踢人后他负责的任务退回未分配；普通成员不能自己退圈） |
| 多圈 | 一人可加入多个圈子并随时切换；圈主可新建圈子、改圈名 | 已完成（圈子 ID 是 3 位大写字母、邀请码 6 位混合字符，都由应用层生成查重；当前圈记在 session 的 `board_id`） |
| 拖拽 | 卡片跨列拖动，落列即写库，刷新不丢 | 已完成（拖动结束整列重排落库，失败自动还原） |
| 筛选 | 按负责人、按优先级（高 / 中 / 低） | 已完成（看板上方两个下拉，选中即过滤，列计数跟着变） |
| 搜索 | 顶栏搜索框按关键词找任务 | 已完成（输入弹联想下拉，点条目自动定位并高亮卡片，高亮保持 3 分钟；只做定位，不隐藏其他卡片） |
| 权限 | 普通成员只能改自己负责的任务；圈主能改本圈所有人的卡片 | 已完成（后端 update / delete / batch / reorder 统一走 `_can_edit`；前端圈主打开任何卡片都可编辑，成员照旧只读并提示负责人） |
| 卡片投递 | 制作卡片发给圈成员，对方签收后卡片才进看板；发送人可追踪与修改 | 已完成（收件箱 ⋯ 放制作卡片 / 卡片追踪 / 全部签收；看板 ⋯ 只放协作圈成员管理，两边不共用） |
| 异常 | 未登录拦截、网络失败提示、后端校验失败提示 | 已完成（401 统一跳登录，断网/500 都有中文提示，接口异常统一返 JSON） |
| 通知与帮助 | 顶部铃铛显示待签收数量、点击定位；问号打开使用说明 | 已完成（无待签收时提示一句，说明弹窗列了 8 条操作要点） |

## 接口清单

统一响应结构：`{"code": 0, "msg": "ok", "data": ...}`，`code` 非 0 表示业务失败；未登录访问受保护接口返回 HTTP 401。

| 方法 | 路径 | 需要登录 | 请求 | 成功返回 `data` |
|---|---|---|---|---|
| POST | `/api/register` | 否 | `{username, password}` | `{id, username, label}` |
| POST | `/api/login` | 否 | `{username, password}` | `{id, username, label}` |
| POST | `/api/logout` | 是 | 无 | `null` |
| GET | `/api/me` | 是 | 无 | `{id, username, label}` |
| POST | `/api/tasks` | 是 | `{title, description?, status?, priority?, assignee_id?, due_date?}` | 任务对象 |
| PATCH | `/api/tasks/<id>` | 是 | 任意上述字段的子集 | 任务对象 |
| DELETE | `/api/tasks/<id>` | 是 | 无 | `{id}` |
| DELETE | `/api/tasks/batch` | 是 | `{ids: [...]}` | `{deleted: [...], skipped: [{id, reason}]}` |
| PUT | `/api/tasks/reorder` | 是 | `{columns: [{status, ids: [...]}]}` | `{updated, skipped}` |
| POST | `/api/cards` | 是 | `{receiver_id, title, description?, priority?, due_date?, note?}` | 投递对象 |
| GET | `/api/cards/inbox` | 是 | 无 | 待签收投递列表 |
| GET | `/api/cards/sent` | 是 | 无 | 我发出的投递列表 |
| POST | `/api/cards/<send_id>/accept` | 是（接收人） | 无 | 投递对象 |
| POST | `/api/cards/accept-all` | 是（接收人） | 无 | `{count}` |
| PATCH | `/api/cards/<send_id>` | 是（发送人） | 卡片字段子集，可带 `receiver_id` | 投递对象 |
| GET | `/api/boards` | 是 | 无 | `{boards: [{id, code, name, is_owner, member_count}], current}` |
| POST | `/api/board` | 是 | `{name}` | 圈信息对象（新建即成为圈主并切过去） |
| PATCH | `/api/board` | 是（圈主） | `{name}` | 圈信息对象 |
| POST | `/api/board/switch` | 是（圈内成员） | `{board_id}`，如 `"FJH"` | 圈信息对象 |
| GET | `/api/board` | 是 | 无 | `{id, code, name, is_owner, invite_code, member_count, members: [...]}` |
| POST | `/api/board/members` | 是（圈主） | `{user_id}`，支持 `"王芳#1003"` 或 `"1003"` | 圈信息对象 |
| DELETE | `/api/board/members/<user_id>` | 是（圈主） | 无 | 圈信息对象 |
| POST | `/api/board/join` | 是 | `{invite_code}`，忽略大小写 | 圈信息对象 |
| GET | `/healthz` | 否 | 无 | `{app}` |

`label` 就是界面用的展示名，格式 `用户名#id`，例如 `李明#1001`。邀请码只在圈主请求时返回，普通成员拿到空串。

## 提交约定（重要）

这台机器上 git 批量删改文件会被重定向进回收站，`merge` 中途被打断就会丢 `.git/objects`（详见 `docs/DEBUG_LOG.md` 的 BUG-001、BUG-005，11-30 连着出过两次）。所以不要手敲一串 git 命令，统一走脚本：

```bash
.venv\Scripts\python.exe tools\safe_git.py "feat: 做了什么"
```

脚本依次做：备份源码到 `../_backups/<时间戳>` → 一条 git 命令一步执行（超时就停）→ `git add` → `git commit` → 把日期分支指向本次提交 → 校验工作区干净。备份目录只保留最近 5 份。

**脚本故意不做 merge**：这台机器上 `merge` 要批量更新工作区文件，会把 `.git` 整个删掉（11-30 连挂两次）。所以日期分支和 `master` 指向同一个提交，代价是历史里看不到 merge 节点，换来的是不会再丢仓库。

几条铁律：

- 任何 git 命令都不许串联，尤其 `branch -f`、`reset --hard`、`merge` 不能写在一条命令里；
- 全程不用 `reset --hard`，它会把工作区一起冲掉；
- 大批量操作前先备份整个目录；
- 推送到 Gitee 是最靠谱的异地备份，做完一段就推一次。

## 文档索引

- 数据库设计：`database/schema.sql`（含字段注释），接口见上方接口清单
- 开发日志：`docs/DEVELOPMENT_LOG.md`
- Debug 日志：`docs/DEBUG_LOG.md`
- AI 协作记录：`docs/AI协作记录.md`
