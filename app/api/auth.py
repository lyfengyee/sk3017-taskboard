"""注册、登录、登出接口。

用户规则（课程设计定的）：
- id 是 4 位数字，注册时随机分配并查重
- 用户名允许重名，登录时按用户名查出所有候选，逐个校验密码
- 密码固定 8 位，必须同时含字母和数字
"""
import random
import re

from flask import request
from flask_login import current_user, login_required, login_user, logout_user
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from ..extensions import db
from ..models import User
from . import bp, fail, ok

USERNAME_MAX = 20
PASSWORD_LENGTH = 8
PASSWORD_PATTERN = re.compile(r"^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8}$")
ID_MIN, ID_MAX = 1000, 9999


def _payload():
    """同时兼容 JSON 和表单提交。"""
    data = request.get_json(silent=True)
    if isinstance(data, dict):
        return data
    return request.form.to_dict()


def _validate(username, password):
    """返回第一条错误信息，全部合法时返回 None。"""
    if not username:
        return "请输入用户名"
    if len(username) > USERNAME_MAX:
        return f"用户名最多 {USERNAME_MAX} 个字符"
    if any(ch.isspace() for ch in username):
        return "用户名里不能有空格"
    if len(password) != PASSWORD_LENGTH:
        return f"密码必须是 {PASSWORD_LENGTH} 位"
    if not PASSWORD_PATTERN.match(password):
        return "密码必须同时包含字母和数字，且只能是字母和数字"
    return None


def _alloc_user_id():
    """随机分配 4 位 ID，已占用就重抽。"""
    for _ in range(100):
        uid = random.randint(ID_MIN, ID_MAX)
        if db.session.get(User, uid) is None:
            return uid
    raise RuntimeError("4 位用户 ID 已用尽")


@bp.post("/register")
def register():
    data = _payload()
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""

    error = _validate(username, password)
    if error:
        return fail(error)

    # 并发下可能撞 ID，靠主键冲突重试
    for _ in range(5):
        uid = _alloc_user_id()
        user = User(
            id=uid,
            username=username,
            password_hash=generate_password_hash(password),
        )
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            continue

        login_user(user, remember=True)
        return ok(
            {"id": user.id, "username": user.username, "label": user.label},
            "注册成功",
        )

    return fail("注册失败，请重试", status=500)


@bp.post("/login")
def login():
    data = _payload()
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""

    if not username or not password:
        return fail("请输入用户名和密码")

    # 同名账号可能有多条，逐条校验密码，命中哪条算哪条
    candidates = User.query.filter_by(username=username).all()
    for user in candidates:
        if check_password_hash(user.password_hash, password):
            login_user(user, remember=True)
            return ok(
                {"id": user.id, "username": user.username, "label": user.label},
                "登录成功",
            )

    # 用户不存在和密码错误给同一句提示，不泄露账号是否存在
    return fail("用户名或密码错误")


@bp.post("/logout")
@login_required
def logout():
    logout_user()
    return ok(msg="已退出登录")


@bp.get("/me")
@login_required
def me():
    return ok(
        {"id": current_user.id, "username": current_user.username, "label": current_user.label}
    )
