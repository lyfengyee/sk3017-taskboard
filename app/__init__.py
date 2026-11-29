"""应用工厂：创建并配置 Flask 实例。"""
from flask import Flask, jsonify, redirect, request, url_for

from .config import Config
from .extensions import db, login_manager


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    db.init_app(app)
    login_manager.init_app(app)

    from .models import User

    @login_manager.user_loader
    def load_user(user_id):
        """按主键取用户，供 flask-login 恢复登录态。"""
        try:
            return db.session.get(User, int(user_id))
        except (TypeError, ValueError):
            return None

    from .api import bp as api_bp
    from .auth import bp as auth_bp
    from .board import bp as board_bp

    app.register_blueprint(api_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(board_bp)

    @app.get("/")
    def index():
        """入口：已登录进看板，未登录由看板路由自己跳登录页。"""
        return redirect(url_for("board.index"))

    @app.get("/healthz")
    def healthz():
        """探活：确认应用起来了，不碰数据库。"""
        return {"code": 0, "msg": "ok", "data": {"app": "sk3017-taskboard"}}

    # ---------------- 统一异常出口（M6） ----------------
    # 接口报错一律返回 JSON，别把 HTML 错误页丢给 fetch，否则前端只会显示"解析失败"
    def _wants_json():
        return request.path.startswith("/api/")

    @app.errorhandler(404)
    def handle_404(err):
        if _wants_json():
            return jsonify({"code": 404, "msg": "接口不存在", "data": None}), 404
        return err

    @app.errorhandler(405)
    def handle_405(err):
        if _wants_json():
            return jsonify({"code": 405, "msg": "请求方法不对", "data": None}), 405
        return err

    @app.errorhandler(500)
    def handle_500(err):
        db.session.rollback()
        if _wants_json():
            return jsonify({"code": 500, "msg": "服务器内部错误，看一下控制台日志", "data": None}), 500
        return err

    return app
