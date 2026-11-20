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
│   ├── models.py              # User、Task 模型
│   ├── auth/                  # 登录、注册、登出
│   ├── board/                 # 看板页面路由
│   ├── api/                   # Ajax 接口（任务 CRUD、拖拽状态流转）
│   ├── static/                # css / js
│   └── templates/             # 页面模板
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

> 数据库已完成，应用代码尚未实现，启动命令在 M0 完成后按实际实现修订。

### 1. 数据库（已完成，可重复执行）

```bash
# schema.sql 里自带 CREATE DATABASE 与 USE，不用手工先建库
mysql -u root -p --default-character-set=utf8mb4 < database/schema.sql
mysql -u root -p --default-character-set=utf8mb4 kanban < database/seed.sql
```

建出来的是 `kanban` 库，四张表：`users`、`boards`、`board_members`、`tasks`。

### 2. 前端原型预览（无需 Python 依赖）

```bash
python -m http.server 8123 --directory app
# 浏览器打开 http://127.0.0.1:8123/templates/board/index.html
```

页面引用的是 `/static/...` 绝对路径，必须走 http 访问，直接双击 html 会丢样式。

### 3. 启动应用（待实现）

```bash
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt

set DATABASE_URL=mysql+pymysql://root:你的密码@localhost:3306/kanban?charset=utf8mb4
set SECRET_KEY=dev-secret

python run.py
# 打开 http://127.0.0.1:5000
```

## 测试账号

| 账号 | 密码 | 说明 |
|---|---|---|
| `li` | `123456` | 李明，协作圈 owner，任务负责人之一 |
| `wang` | `123456` | 王芳，协作圈 member，用于验证"只能编辑自己负责的任务" |

圈子「团队任务看板」邀请码：`KANBAN26`。

## 功能清单

| 模块 | 功能 | 状态 |
|---|---|---|
| 数据库 | 四张表 + 测试数据 | 已完成 |
| 界面 | 三栏布局、深色主题、面板显隐开关 | 静态原型完成 |
| 认证 | 注册 / 登录 / 登出，未登录接口返回 401 | 未开始 |
| 看板 | 三列展示（待办 / 进行中 / 已完成） | 静态原型完成 |
| 任务 | 新建、编辑、删除（Ajax） | 未开始（原型可临时添加，不落库） |
| 拖拽 | 卡片跨列拖动，落列即写库，刷新不丢 | 前端可拖，未持久化 |
| 筛选 | 按负责人、按优先级（高 / 中 / 低） | 未开始 |
| 权限 | 登录后只能编辑自己负责的任务，看板全局可见 | 未开始 |
| 异常 | 未登录拦截、网络失败提示、后端校验失败提示 | 未开始 |

## 文档索引

- 接口文档与数据库设计：`docs/`（待补）
- 开发日志：`docs/DEVELOPMENT_LOG.md`
- Debug 日志：`docs/DEBUG_LOG.md`
- AI 协作记录：`docs/AI协作记录.md`
