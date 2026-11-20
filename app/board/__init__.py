"""看板页面蓝图。"""
from flask import Blueprint

bp = Blueprint("board", __name__)

from . import routes  # noqa: E402,F401
