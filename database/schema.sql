-- ===========================================================
-- SK3017 课程设计 · 团队任务看板（题目四）
-- 建库与建表脚本
-- MySQL 8.0.42 / utf8mb4
-- 执行：mysql -u root -p < database/schema.sql
-- ===========================================================

CREATE DATABASE IF NOT EXISTS kanban
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_0900_ai_ci;

USE kanban;

-- 先删后建，方便反复初始化（按外键依赖倒序删）
DROP TABLE IF EXISTS card_sends;
DROP TABLE IF EXISTS tasks;
DROP TABLE IF EXISTS board_members;
DROP TABLE IF EXISTS boards;
DROP TABLE IF EXISTS users;

-- -----------------------------------------------------------
-- 1. 用户信息表
-- id：4 位用户 ID（1000-9999），注册时随机生成、查重，不用自增
-- username：允许重名；登录时按用户名查出候选，再逐个校验密码
-- 密码规则：8 位，必须同时含字母和数字（后端校验）
-- -----------------------------------------------------------
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL                COMMENT '4 位用户 ID（1000-9999）',
  username      VARCHAR(50)  NOT NULL                COMMENT '用户名，允许重名',
  password_hash VARCHAR(255) NOT NULL                COMMENT 'werkzeug 密码哈希',
  email         VARCHAR(120) DEFAULT NULL            COMMENT '邮箱，可空',
  avatar_color  CHAR(7)      NOT NULL DEFAULT '#579dff' COMMENT '头像底色',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  KEY idx_users_username (username)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '用户信息表（4 位 id 主键，用户名可重名）';

-- -----------------------------------------------------------
-- 2. 多人协作圈表（看板 / 协作空间）
-- id：3 位大写字母，注册/新建圈子时随机生成、查重，和 4 位数字的用户 ID 一眼能区分
-- invite_code：6 位随机邀请码，大小写字母 + 数字
-- 一个用户可以加入多个圈子，当前看哪个圈记在登录会话里
-- -----------------------------------------------------------
CREATE TABLE boards (
  id          CHAR(3)      NOT NULL                COMMENT '圈子 ID：3 位大写字母（如 QKB）',
  name        VARCHAR(100) NOT NULL                COMMENT '圈子名称',
  description VARCHAR(255) DEFAULT NULL            COMMENT '简介',
  owner_id    INT UNSIGNED NOT NULL                COMMENT '创建者',
  invite_code CHAR(6)      NOT NULL                COMMENT '加入圈子的邀请码，6 位随机字母数字',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_boards_invite (invite_code),
  KEY idx_boards_owner (owner_id),
  CONSTRAINT fk_boards_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '多人协作圈表（圈子 ID 为 3 位大写字母）';

-- -----------------------------------------------------------
-- 3. 协作圈成员表（圈与用户多对多，第三张表存不下这个关系）
-- -----------------------------------------------------------
CREATE TABLE board_members (
  board_id  CHAR(3)      NOT NULL COMMENT '圈（3 位大写字母）',
  user_id   INT UNSIGNED NOT NULL COMMENT '成员',
  role      ENUM('owner', 'member') NOT NULL DEFAULT 'member' COMMENT '角色',
  joined_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
  PRIMARY KEY (board_id, user_id),
  KEY idx_bm_user (user_id),
  CONSTRAINT fk_bm_board FOREIGN KEY (board_id) REFERENCES boards (id) ON DELETE CASCADE,
  CONSTRAINT fk_bm_user  FOREIGN KEY (user_id)  REFERENCES users (id)  ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '协作圈成员表';

-- -----------------------------------------------------------
-- 4. 待办事务表（任务卡片）
-- status / priority 存英文枚举，中文只在界面显示
-- -----------------------------------------------------------
CREATE TABLE tasks (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  board_id    CHAR(3)      NOT NULL                COMMENT '所属圈（3 位大写字母）',
  title       VARCHAR(120) NOT NULL                COMMENT '标题',
  description TEXT         DEFAULT NULL            COMMENT '描述',
  status      ENUM('todo', 'doing', 'done') NOT NULL DEFAULT 'todo'     COMMENT '所在列',
  priority    ENUM('high', 'medium', 'low') NOT NULL DEFAULT 'medium'   COMMENT '优先级',
  assignee_id INT UNSIGNED DEFAULT NULL            COMMENT '负责人',
  creator_id  INT UNSIGNED NOT NULL                COMMENT '创建者',
  due_date    DATE         DEFAULT NULL            COMMENT '截止日期',
  sort_order  INT          NOT NULL DEFAULT 0      COMMENT '同列内排序，拖拽用',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (id),
  KEY idx_tasks_board_status (board_id, status, sort_order),
  KEY idx_tasks_assignee (assignee_id),
  CONSTRAINT fk_tasks_board    FOREIGN KEY (board_id)    REFERENCES boards (id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_assignee FOREIGN KEY (assignee_id) REFERENCES users (id)  ON DELETE SET NULL,
  CONSTRAINT fk_tasks_creator  FOREIGN KEY (creator_id)  REFERENCES users (id)  ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '待办事务表';

-- -----------------------------------------------------------
-- 5. 卡片投递与签收记录表
-- 发送人把卡片发给接收人，先落一条 pending：卡片不进看板列，
-- 只出现在接收人收件箱；接收人点签收后状态变 accepted，卡片才进看板。
-- tasks 表不参与这层状态，历史数据零影响。
-- -----------------------------------------------------------
CREATE TABLE card_sends (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  task_id     INT UNSIGNED NOT NULL                COMMENT '被投递的卡片',
  board_id    CHAR(3)      NOT NULL                COMMENT '所属圈（3 位大写字母）',
  sender_id   INT UNSIGNED NOT NULL                COMMENT '发送人',
  receiver_id INT UNSIGNED NOT NULL                COMMENT '接收人',
  status      ENUM('pending', 'accepted', 'revoked') NOT NULL DEFAULT 'pending' COMMENT '投递状态',
  note        VARCHAR(255) DEFAULT NULL            COMMENT '附言',
  sent_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '发送时间',
  accepted_at DATETIME     DEFAULT NULL            COMMENT '签收时间',
  PRIMARY KEY (id),
  KEY idx_send_task (task_id),
  KEY idx_send_receiver (receiver_id, status),
  KEY idx_send_sender (sender_id, status),
  KEY fk_send_board (board_id),
  CONSTRAINT fk_send_task     FOREIGN KEY (task_id)     REFERENCES tasks (id)  ON DELETE CASCADE,
  CONSTRAINT fk_send_board    FOREIGN KEY (board_id)    REFERENCES boards (id) ON DELETE CASCADE,
  CONSTRAINT fk_send_sender   FOREIGN KEY (sender_id)   REFERENCES users (id)  ON DELETE CASCADE,
  CONSTRAINT fk_send_receiver FOREIGN KEY (receiver_id) REFERENCES users (id)  ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '卡片投递与签收记录表';
