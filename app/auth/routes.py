"""登录、注册页面路由。

目前只渲染页面，提交逻辑等接口部分一起做。
"""
from flask import render_template

from . import bp


@bp.get("/login")
def login():
    return render_template("auth/login.html")


@bp.get("/register")
def register():
    return render_template("auth/register.html")
