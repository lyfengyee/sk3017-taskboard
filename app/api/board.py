"""协作圈接口：成员名单、加人、踢人、邀请码加入。

权限：
- 只有圈主能加人 / 踢人，普通成员只能看名单
- 邀请码只发给圈主，避免成员随便拉人
"""
from flask import request
from flask_login import current_user, login_required

from ..extensions import db
from ..models import Board, BoardMember, Task, User
from . import bp, fail, ok


def _payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _current_board():
    """当前用户所在的第一个协作圈，没有返回 None。"""
    return (
        Board.query.join(BoardMember, BoardMember.board_id == Board.id)
        .filter(BoardMember.user_id == current_user.id)
        .order_by(Board.id)
        .first()
    )


def _member_json(member):
    user = member.user
    return {
        "id": user.id,
        "username": user.username,
        "label": user.label,
        "color": user.avatar_color,
        "initial": user.username[0] if user.username else "?",
        "role": member.role,
        "is_self": member.user_id == current_user.id,
    }


def _board_json(board):
    is_owner = board.owner_id == current_user.id
    members = sorted(board.members, key=lambda m: (m.role != "owner", m.user_id))
    return {
        "id": board.id,
        "name": board.name,
        "is_owner": is_owner,
        "invite_code": board.invite_code if is_owner else "",
        "members": [_member_json(m) for m in members],
    }


@bp.get("/board")
@login_required
def get_board():
    board = _current_board()
    if board is None:
        return fail("你还没有加入任何协作圈", status=404)
    return ok(_board_json(board))


@bp.post("/board/members")
@login_required
def add_member():
    board = _current_board()
    if board is None:
        return fail("你还没有加入任何协作圈", status=404)
    if board.owner_id != current_user.id:
        return fail("只有圈主能添加成员", status=403)

    raw = _payload().get("user_id")
    if isinstance(raw, str):
        raw = raw.strip()
    if not raw:
        return fail("请填写要添加的用户，格式 用户名#ID")

    # 支持 "王芳#1003" 和纯 ID "1003"
    name_hint = ""
    if isinstance(raw, str) and "#" in raw:
        name_hint, _, id_part = raw.rpartition("#")
        name_hint = name_hint.strip()
        raw = id_part.strip()

    try:
        uid = int(raw)
    except (TypeError, ValueError):
        return fail("用户 ID 应该是数字，格式 用户名#ID，例如 王芳#1003")

    user = db.session.get(User, uid)
    if user is None:
        return fail("没有这个用户，检查一下 ID")
    if name_hint and user.username != name_hint:
        return fail(f"用户名和 ID 对不上，{uid} 对应的是 {user.label}")
    if db.session.get(BoardMember, (board.id, uid)) is not None:
        return fail("这个人已经在协作圈里了")

    db.session.add(BoardMember(board_id=board.id, user_id=uid, role="member"))
    db.session.commit()
    return ok(_board_json(board), f"已添加 {user.label}")


@bp.delete("/board/members/<int:user_id>")
@login_required
def remove_member(user_id):
    board = _current_board()
    if board is None:
        return fail("你还没有加入任何协作圈", status=404)
    if board.owner_id != current_user.id:
        return fail("只有圈主能移除成员", status=403)
    if user_id == board.owner_id:
        return fail("圈主不能把自己移除")

    member = db.session.get(BoardMember, (board.id, user_id))
    if member is None:
        return fail("这个人不在协作圈里", status=404)

    label = member.user.label
    # 人走了，他负责的任务退回收件箱，别留下悬空负责人
    Task.query.filter_by(board_id=board.id, assignee_id=user_id).update(
        {"assignee_id": None}, synchronize_session=False
    )
    db.session.delete(member)
    db.session.commit()
    return ok(_board_json(board), f"已移除 {label}")


@bp.post("/board/join")
@login_required
def join_board():
    code = (_payload().get("invite_code") or "").strip().upper()
    if not code:
        return fail("请输入邀请码")

    board = Board.query.filter(db.func.upper(Board.invite_code) == code).first()
    if board is None:
        return fail("邀请码不对，检查一下有没有输错")
    if db.session.get(BoardMember, (board.id, current_user.id)) is not None:
        return fail("你已经在这个协作圈里了")

    db.session.add(
        BoardMember(board_id=board.id, user_id=current_user.id, role="member")
    )
    db.session.commit()
    return ok(_board_json(board), f"已加入 {board.name}")
