"""登录、注册页面路由。

已登录用户直接进看板，不用再看这两页。
"""
from flask import redirect, render_template, url_for
from flask_login import current_user

from . import bp


@bp.get("/login")
def login():
    if current_user.is_authenticated:
        return redirect(url_for("board.index"))
    return render_template("auth/login.html")


@bp.get("/register")
def register():
    if current_user.is_authenticated:
        return redirect(url_for("board.index"))
    return render_template("auth/register.html")
