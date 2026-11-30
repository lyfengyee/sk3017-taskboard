"""Ajax 接口蓝图。

统一响应结构：{"code": 0, "msg": "...", "data": ...}
- code 0 表示成功，非 0 表示业务失败
- 未登录由 login_manager.unauthorized_handler 返回 401
"""
from flask import Blueprint, jsonify

bp = Blueprint("api", __name__, url_prefix="/api")


def ok(data=None, msg="ok"):
    """成功响应。"""
    return jsonify({"code": 0, "msg": msg, "data": data})


def fail(msg, code=1, status=200, data=None):
    """失败响应，status 用于需要非 200 的业务场景（如 401、500）。"""
    return jsonify({"code": code, "msg": msg, "data": data}), status


from . import auth, board, cards, tasks  # noqa: E402,F401  放在底部避免循环导入
