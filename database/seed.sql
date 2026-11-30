-- ===========================================================
-- SK3017 课程设计 · 团队任务看板（题目四）
-- 测试数据脚本（先执行 schema.sql）
-- 执行：mysql -u root -p kanban < database/seed.sql
-- 测试账号（密码均为 8 位、含字母和数字）：
--   李明 / kanban01   （id 1001，协作圈 owner）
--   李明 / kanban02   （id 1002，同名用户，验证重名）
--   王芳 / wang2026   （id 1003）
-- ===========================================================

USE kanban;

SET NAMES utf8mb4;

-- 清空旧数据（重复执行不会叠加，按外键依赖倒序）
DELETE FROM card_sends;
DELETE FROM tasks;
DELETE FROM board_members;
DELETE FROM boards;
DELETE FROM users;
ALTER TABLE tasks AUTO_INCREMENT = 1;
ALTER TABLE card_sends AUTO_INCREMENT = 1;

-- -----------------------------------------------------------
-- 用户：id 是 4 位数字，用户名允许重名，靠 id 区分、靠密码登录
-- 1001 与 1002 都叫"李明"，密码不同，专门用来验证重名场景
-- 密码哈希由 werkzeug 默认的 pbkdf2:sha256:600000 生成
-- -----------------------------------------------------------
INSERT INTO users (id, username, password_hash, email, avatar_color) VALUES
(1001, '李明', 'pbkdf2:sha256:600000$Rm8dK3xT$6d342c19989a501534be6099633dc044a85030f6e489f7fa40d93b7cc57ffa03', 'liming@example.com',   '#f5c6a5'),
(1002, '李明', 'pbkdf2:sha256:600000$Wp2nJ7vQ$51d5d2056dd224b7beb69fdeef1fd67ea0c50b08edca1db9c127ffb5141dc9fc', 'liming2@example.com',  '#e5a5c9'),
(1003, '王芳', 'pbkdf2:sha256:600000$Bq5tH9mL$ecda183c29a8e0ffeb6bab23ae6fe3298c0f5f5d4600d19e1115da5381f66018', 'wangfang@example.com', '#a5c9f5');

-- -----------------------------------------------------------
-- 协作圈：圈子 ID 是 3 位大写字母，邀请码是 6 位字母数字
-- 1001 同时在两个圈里，用来演示"我的圈子"切换
-- -----------------------------------------------------------
INSERT INTO boards (id, name, description, owner_id, invite_code) VALUES
('KBN', '团队任务看板', 'SK3017 课程设计，题目四', 1001, 'Kbn26Q'),
('STD', '课设讨论组', '第二个圈子，验证一人多圈', 1003, 'Stu7pR');

INSERT INTO board_members (board_id, user_id, role) VALUES
('KBN', 1001, 'owner'),
('KBN', 1002, 'member'),
('KBN', 1003, 'member'),
('STD', 1003, 'owner'),
('STD', 1001, 'member');

-- -----------------------------------------------------------
-- 任务：与前端原型的三列卡片一一对应
-- 负责人：1001 = 李明，1003 = 王芳
-- -----------------------------------------------------------
INSERT INTO tasks (board_id, title, description, status, priority, assignee_id, creator_id, due_date, sort_order) VALUES
-- 待办
('KBN', '设计数据库表结构', 'users 与 tasks 两张表，状态用枚举', 'todo', 'high',   1001, 1001, '2026-11-22', 10),
('KBN', '编写登录页与看板页', '先出静态版，接口后接',               'todo', 'medium', 1003, 1001, '2026-11-23', 20),
('KBN', '整理接口文档', 'URL、方法、参数、返回值四项',              'todo', 'low',    1001, 1001, '2026-11-25', 30),
-- 进行中
('KBN', '实现任务 CRUD 接口', '增删改走 Ajax，统一返回 code/msg/data', 'doing', 'high',   1001, 1001, '2026-11-21', 10),
('KBN', '拖拽持久化调试', '落列后调状态接口，刷新不丢',              'doing', 'medium', 1003, 1001, '2026-11-24', 20),
-- 已完成
('KBN', '搭建项目骨架并推送 Gitee', '目录、README、文档框架已上线',  'done', 'low', 1001, 1001, '2026-11-19', 10),
('KBN', '读完课程设计要求', '确定走路线 B，选题目四',               'done', 'low', 1003, 1003, '2026-11-18', 20),
-- 没分配负责人：会出现在左侧收件箱里，等整理
('KBN', '整理会议纪要', '下次开会后分配负责人',                    'todo', 'medium', NULL, 1001, NULL, 40),
-- 第二个圈子（STD）里的任务，切圈后能看到
('STD', '确定讨论组分工', '圈主王芳负责排期',                      'todo', 'high',   1003, 1003, '2026-12-02', 10),
('STD', '整理课设参考资料', '已收进 docs 目录',                    'done', 'low',    1001, 1001, '2026-11-28', 10);

-- -----------------------------------------------------------
-- 自检
-- -----------------------------------------------------------
SELECT id, username, LENGTH(password_hash) AS hash_len FROM users ORDER BY id;
SELECT 'users' AS t, COUNT(*) AS n FROM users
UNION ALL SELECT 'boards', COUNT(*) FROM boards
UNION ALL SELECT 'board_members', COUNT(*) FROM board_members
UNION ALL SELECT 'tasks', COUNT(*) FROM tasks;
