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
DROP TABLE IF EXISTS tasks;
DROP TABLE IF EXISTS board_members;
DROP TABLE IF EXISTS boards;
DROP TABLE IF EXISTS users;

-- -----------------------------------------------------------
-- 1. 用户信息表
-- -----------------------------------------------------------
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  username      VARCHAR(50)  NOT NULL                COMMENT '登录名',
  password_hash VARCHAR(255) NOT NULL                COMMENT 'werkzeug 密码哈希',
  display_name  VARCHAR(50)  NOT NULL                COMMENT '显示名，卡片头像取首字',
  email         VARCHAR(120) DEFAULT NULL            COMMENT '邮箱，可空',
  avatar_color  CHAR(7)      NOT NULL DEFAULT '#579dff' COMMENT '头像底色',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '用户信息表';

-- -----------------------------------------------------------
-- 2. 多人协作圈表（看板 / 协作空间）
-- -----------------------------------------------------------
CREATE TABLE boards (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  name        VARCHAR(100) NOT NULL                COMMENT '圈子名称',
  description VARCHAR(255) DEFAULT NULL            COMMENT '简介',
  owner_id    INT UNSIGNED NOT NULL                COMMENT '创建者',
  invite_code CHAR(8)      NOT NULL                COMMENT '加入圈子的邀请码',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_boards_invite (invite_code),
  KEY idx_boards_owner (owner_id),
  CONSTRAINT fk_boards_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '多人协作圈表';

-- -----------------------------------------------------------
-- 3. 协作圈成员表（圈与用户多对多，第三张表存不下这个关系）
-- -----------------------------------------------------------
CREATE TABLE board_members (
  board_id  INT UNSIGNED NOT NULL COMMENT '圈',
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
  board_id    INT UNSIGNED NOT NULL                COMMENT '所属圈',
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
