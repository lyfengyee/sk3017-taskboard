"""协作圈接口：我的圈子、切换、新建、改名、成员、邀请码。

权限：
- 只有圈主能改名 / 加人 / 踢人，普通成员只能看名单
- 邀请码只发给圈主，成员不能拿邀请码自己去拉人
- 成员不能自己退圈，只能圈主移除
- 一个人可以加入多个圈子，当前看哪个圈记在会话里，用 /api/board/switch 切
"""
from flask import request
from flask_login import current_user, login_required

from ..board_scope import create_board, current_board, my_boards, use_board
from ..extensions import db
from ..models import Board, BoardMember, Task, User
from . import bp, fail, ok

NAME_MAX = 100


def _payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _clean_name(raw):
    """圈名校验，返回 (name, 错误)。"""
    name = (raw or "").strip()
    if not name:
        return None, "圈子名字不能为空"
    if len(name) > NAME_MAX:
        return None, f"圈子名字最多 {NAME_MAX} 个字符"
    return name, None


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
        "code": board.id,
        "name": board.name,
        "is_owner": is_owner,
        "invite_code": board.invite_code if is_owner else "",
        "members": [_member_json(m) for m in members],
        "member_count": len(members),
    }


def _board_brief(board):
    """头像菜单里的圈子列表够用的字段。"""
    return {
        "id": board.id,
        "code": board.id,
        "name": board.name,
        "is_owner": board.owner_id == current_user.id,
        "member_count": len(board.members),
    }


@bp.get("/boards")
@login_required
def list_boards():
    """我加入的全部圈子，外加当前正在看的那个。"""
    boards = my_boards()
    board = current_board(boards)
    return ok(
        {
            "boards": [_board_brief(b) for b in boards],
            "current": board.id if board else None,
        }
    )


@bp.get("/board")
@login_required
def get_board():
    board = current_board()
    if board is None:
        return fail("你还没有加入任何协作圈", status=404)
    return ok(_board_json(board))


@bp.post("/board")
@login_required
def create_new_board():
    """新建圈子：自己当圈主，建完直接切过去。"""
    name, error = _clean_name(_payload().get("name"))
    if error:
        return fail(error)
    board = create_board(name, current_user.id)
    use_board(board)
    return ok(_board_json(board), f"圈子「{board.name}」已创建")


@bp.patch("/board")
@login_required
def rename_board():
    """改圈名，只有圈主能改。"""
    board = current_board()
    if board is None:
        return fail("你还没有加入任何协作圈", status=404)
    if board.owner_id != current_user.id:
        return fail("只有圈主能改圈名", status=403)

    name, error = _clean_name(_payload().get("name"))
    if error:
        return fail(error)
    board.name = name
    db.session.commit()
    return ok(_board_json(board), "圈名已更新")


@bp.post("/board/switch")
@login_required
def switch_board():
    """切换当前圈子：只认自己加入过的圈。"""
    code = str(_payload().get("board_id") or "").strip().upper()
    if not code:
        return fail("缺少圈子 ID")

    board = db.session.get(Board, code)
    if board is None or db.session.get(BoardMember, (board.id, current_user.id)) is None:
        return fail("你不在这个圈子里", status=403)

    use_board(board)
    return ok(_board_json(board), f"已切换到「{board.name}」")


@bp.post("/board/members")
@login_required
def add_member():
    board = current_board()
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
    board = current_board()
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
    """用邀请码加入圈子，加完切过去。"""
    code = (_payload().get("invite_code") or "").strip()
    if not code:
        return fail("请输入邀请码")

    # 邀请码里大小写都有，按大小写不敏感匹配，用户不用纠结大小写
    board = Board.query.filter(
        db.func.upper(Board.invite_code) == code.upper()
    ).first()
    if board is None:
        return fail("邀请码不对，检查一下有没有输错")
    if db.session.get(BoardMember, (board.id, current_user.id)) is not None:
        return fail("你已经在这个协作圈里了")

    db.session.add(
        BoardMember(board_id=board.id, user_id=current_user.id, role="member")
    )
    db.session.commit()
    use_board(board)
    return ok(_board_json(board), f"已加入「{board.name}」")
