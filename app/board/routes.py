"""看板页面路由。"""
from flask import render_template
from flask_login import login_required

from . import bp


@bp.get("/board")
@login_required
def index():
    return render_template("board/index.html")
