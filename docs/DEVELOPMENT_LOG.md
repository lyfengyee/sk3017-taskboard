# 团队任务看板（Trello 迷你版）开发日志

> 课程设计：SK3017《Python Web 企业级项目开发》｜路线 B（题库选题 + AI Coding）｜选题：题目四
> 写法要求：里程碑总览 + 按日期记录，当天事当天记，不攒到最后补写。
> 每条日志四要素：今日进展 / 遇到问题 / 产出 / 里程碑。报过错又修好的，去 DEBUG_LOG.md 记编号，这里只引用编号。

## 一、里程碑总览

| 里程碑 | 达成日期 | 内容 | 验收标准（我自己的完成标志） |
|---|---|---|---|
| M0 项目启动 | | 环境、MySQL 建库、项目骨架 | `python run.py` 能跑，首页能通，数据库表建好 |
| M1 认证模块 | | 注册 / 登录 / 登出，session 登录态 | 未登录访问接口返回 401，登录后能看到看板 |
| M2 看板展示 | | 三列渲染，卡片字段齐全 | 三列按状态分组显示，负责人/优先级/截止日期都对 |
| M3 任务 CRUD | | 新建、编辑、删除（全 Ajax） | 增删改不刷新页面，失败有明确提示 |
| M4 拖拽持久化 | | 原生 Drag & Drop + 状态接口 | 拖拽后刷新页面位置不丢 |
| M5 筛选与权限 | | 按负责人/优先级筛选，只能改自己的任务 | 两个账号互测，越权编辑被拒绝 |
| M6 异常与交付 | | 401、断网、后端校验失败的界面反馈 + 文档 | 演示无网拖拽有提示，日志/报告/截图齐全 |

> 达成才打 ✅，没达成就写在次日的"今日进展"里继续推进。

## 二、开发日志（按日期）

### 2026-11-19（周三）开工：明确任务 + 建项目骨架 + 推送 Gitee —— 🚩 M0
**今日进展**：
1. **明确任务**：走路线 B，选题目四"团队任务看板（类 Trello 迷你版）"。读完全部课程设计要求、选题题库、两份示例日志，把提交物清单拆成 M0~M6 七个里程碑。
2. **创建项目骨架**：以 `ClassDesign` 目录为仓库根，建 `app/`（auth / board / api / static / templates）、`database/`、`docs/`、`screenshots/`；写 `README.md`（首行注明选题）、`requirements.txt`、`.gitignore`。
3. **文档框架**：`docs/` 下建好 `DEVELOPMENT_LOG.md`、`DEBUG_LOG.md`、`AI协作记录.md` 三份，格式对齐课程示例。
4. **上传 Gitee**：新建仓库 `sk3017-taskboard`，完成首次提交并推送（https://gitee.com/F3ngyee/sk3017-taskboard）。
**遇到问题**：无编码类问题。开工前先定了两个决策：仓库顶层是否再套一级目录（最终直接用 `ClassDesign` 作根，避免多一层）；老师发的报告模板放哪（移入 `docs/` 保留，不删）。另外 `.gitignore` 补了 `.workbuddy/`、`.idea/`，防止助手工作目录和 IDE 配置进仓库。
**产出**：可提交的项目骨架 + 三份文档框架，代码仓库已上线。
**里程碑**：M0 进行中（还差 MySQL 建库与最小可运行应用）。

### 2026-11-20（周五）前端原型 + MySQL 建库 —— 🚩 M0
**今日进展**：
1. **前端静态原型**：照 Trello 深色界面截图做三栏布局——左边收件箱、中间计划、右边看板，顶部栏加搜索与"新建任务"，底部三个选项（收件箱 / 计划 / 看板）控制对应面板显隐。看板三列各自带色条，卡片显示标题、描述、优先级、负责人、截止日期；原生 Drag & Drop 可以跨列拖动，落列会给"已完成"加删除线样式并实时更新列计数；每列能内联新增卡片，收件箱回车能快速记录。目前数据全写在前端，刷新即还原。
2. **MySQL 建库**：连本机 MySQL 8.0.42（127.0.0.1:3306），建 `kanban` 库（utf8mb4），写 `database/schema.sql` 建四张表：`users` 用户信息、`boards` 多人协作圈、`board_members` 圈成员关联、`tasks` 待办事务。用户表按要求改成：`id` 作 4 位唯一标识（1000-9999，注册时生成），`username` 去掉唯一约束、允许重名，界面统一显示 `用户名#id`；密码规则定为 8 位且必须含字母和数字。`database/seed.sql` 灌测试数据：李明 / kanban01（id 1001）、李明 / kanban02（id 1002，重名账号）、王芳 / wang2026（id 1003），协作圈"团队任务看板"（邀请码 KANBAN26），3 名成员、7 条任务与前端卡片一一对应。两个脚本都先清再建，可重复执行。
3. **应用入口**：加 `run.py` 和 `app/__init__.py` 的应用工厂 `create_app()`，拆出 `config.py`（数据库 URI、SECRET_KEY，都能用环境变量覆盖）、`extensions.py`（db、login_manager）、`models.py`（四张表的 ORM 映射，User 带 `label` 属性直接拼 `用户名#id`）；注册 `auth`（/login、/register）和 `board`（/board）两个蓝图，根路径暂时跳看板，另加 `/healthz` 探活。建 `.venv` 装了 Flask 3.1.3 / Flask-SQLAlchemy 3.1.1 / Flask-Login 0.6.3 / PyMySQL，模板里的静态资源引用和跳转改成 `url_for`。`python run.py` 起来后 /login、/register、/board 全部 200，ORM 查到 3 个用户、1 个圈、7 条任务，两条同名"李明"分别取出 `李明#1001`、`李明#1002`。
**遇到问题**：原计划只建"用户 / 待办事务 / 多人协作圈"三张表，但圈与用户是多对多，三张表放不下成员关系，硬塞成逗号分隔字符串后期查成员和权限全是坑，于是补了 `board_members` 关联表，用 (board_id, user_id) 复合主键。另外密码哈希是用标准库按 werkzeug 的 `pbkdf2:sha256:600000` 格式算的，本机没装 werkzeug 没法实测 `check_password_hash`，写登录功能时要先验证一次。接应用工厂时又踩了一个：先 `login_manager.init_app(app)` 却没写 `user_loader`，三个页面全 500（`Missing user_loader or request_loader`），补上 `@login_manager.user_loader` 才通——flask-login 在渲染模板时就会去加载当前用户，不是等到点了登录才触发。
**产出**：可交互的前端原型（`app/templates/board/index.html` + `static/css/board.css` + `static/js/board.js`）、可重复执行的建库与测试数据脚本、可 `python run.py` 启动的 Flask 骨架（路由 + ORM 映射）。
**里程碑**：M0 进行中（应用能跑起来了，还差登录逻辑与真实数据接入）。

<!--
以后每天照这个格式追加一条：
### 2026-MM-DD（周X）标题 —— 🚩 Mx（达成才写这段）
**今日进展**：
**遇到问题**：
**产出**：
**里程碑**：Mx ✅ / 进行中
-->
