"""看板页面路由。"""
from flask import render_template

from . import bp


@bp.get("/board")
def index():
    return render_template("board/index.html")
