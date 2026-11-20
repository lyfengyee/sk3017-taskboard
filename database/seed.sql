-- ===========================================================
-- SK3017 课程设计 · 团队任务看板（题目四）
-- 测试数据脚本（先执行 schema.sql）
-- 执行：mysql -u root -p kanban < database/seed.sql
-- 测试账号：li / 123456、wang / 123456
-- ===========================================================

USE kanban;

SET NAMES utf8mb4;

-- 清空旧数据（重复执行不会叠加）
DELETE FROM tasks;
DELETE FROM board_members;
DELETE FROM boards;
DELETE FROM users;
ALTER TABLE users AUTO_INCREMENT = 1;
ALTER TABLE boards AUTO_INCREMENT = 1;
ALTER TABLE tasks AUTO_INCREMENT = 1;

-- -----------------------------------------------------------
-- 用户：li（李明）负责若干任务，wang（王芳）是另一成员
-- 密码均为 123456，哈希由 werkzeug 默认的 pbkdf2:sha256:600000 生成
-- -----------------------------------------------------------
INSERT INTO users (id, username, password_hash, display_name, email, avatar_color) VALUES
(1, 'li',   'pbkdf2:sha256:600000$Kx7mQ2pR$85ba33c6521d807e1d88f58001d9b0e861064e08619979313e61b773d055f695', '李明', 'liming@example.com', '#f5c6a5'),
(2, 'wang', 'pbkdf2:sha256:600000$Tn4vB9sL$c0b14d91a0b64bd414da8267fd95988bdd95b159c5458186a3faf870ae141bde', '王芳', 'wangfang@example.com', '#a5c9f5');

-- -----------------------------------------------------------
-- 协作圈：一个默认圈，邀请码 KANBAN26
-- -----------------------------------------------------------
INSERT INTO boards (id, name, description, owner_id, invite_code) VALUES
(1, '团队任务看板', 'SK3017 课程设计，题目四', 1, 'KANBAN26');

INSERT INTO board_members (board_id, user_id, role) VALUES
(1, 1, 'owner'),
(1, 2, 'member');

-- -----------------------------------------------------------
-- 任务：与前端原型的三列卡片一一对应
-- -----------------------------------------------------------
INSERT INTO tasks (board_id, title, description, status, priority, assignee_id, creator_id, due_date, sort_order) VALUES
-- 待办
(1, '设计数据库表结构', 'users 与 tasks 两张表，状态用枚举', 'todo', 'high',   1, 1, '2026-11-22', 10),
(1, '编写登录页与看板页', '先出静态版，接口后接',               'todo', 'medium', 2, 1, '2026-11-23', 20),
(1, '整理接口文档', 'URL、方法、参数、返回值四项',              'todo', 'low',    1, 1, '2026-11-25', 30),
-- 进行中
(1, '实现任务 CRUD 接口', '增删改走 Ajax，统一返回 code/msg/data', 'doing', 'high',   1, 1, '2026-11-21', 10),
(1, '拖拽持久化调试', '落列后调状态接口，刷新不丢',              'doing', 'medium', 2, 2, '2026-11-24', 20),
-- 已完成
(1, '搭建项目骨架并推送 Gitee', '目录、README、文档框架已上线',  'done', 'low', 1, 1, '2026-11-19', 10),
(1, '读完课程设计要求', '确定走路线 B，选题目四',               'done', 'low', 2, 2, '2026-11-18', 20);

-- -----------------------------------------------------------
-- 自检
-- -----------------------------------------------------------
SELECT 'users' AS t, COUNT(*) AS n FROM users
UNION ALL SELECT 'boards', COUNT(*) FROM boards
UNION ALL SELECT 'board_members', COUNT(*) FROM board_members
UNION ALL SELECT 'tasks', COUNT(*) FROM tasks;
