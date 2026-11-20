"""扩展实例集中放这里，避免循环导入。"""
from flask import jsonify, redirect, request, url_for
from flask_login import LoginManager
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()

login_manager = LoginManager()
login_manager.login_view = "auth.login"
login_manager.login_message = "请先登录"
login_manager.login_message_category = "warning"


@login_manager.unauthorized_handler
def unauthorized():
    """未登录：接口返回 401 JSON，页面跳登录页并记住来源。"""
    if request.path.startswith("/api/"):
        return jsonify({"code": 401, "msg": "请先登录", "data": None}), 401
    return redirect(url_for("auth.login", next=request.path))
