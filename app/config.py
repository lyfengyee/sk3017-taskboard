"""应用配置。

数据库连接优先读环境变量 DATABASE_URL，没配就用本地默认值。
"""
import os


class Config:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me")

    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        "mysql+pymysql://root:123456@127.0.0.1:3306/kanban?charset=utf8mb4",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # 长时间空闲后 MySQL 会断开连接，预 ping + 定期回收，避免接口偶发 500
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,
        "pool_recycle": 3600,
    }
