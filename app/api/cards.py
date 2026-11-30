"""卡片投递接口：制作发送、收件箱、签收、追踪、发送者修改。

流程：
- 发送：先建一张 tasks 记录（负责人＝接收人，状态 todo），再落一条 card_sends(pending)
- 待签收期间卡片不进看板，只出现在接收人的收件箱
- 接收人签收 → card_sends 变 accepted，卡片出现在看板"待办"列
- 发送人在待签收期间可以改卡片内容，也能看到有没有被签收
"""
from datetime import datetime

from flask import request
from flask_login import current_user, login_required

from ..board_scope import current_board
from ..extensions import db
from ..models import BoardMember, CardSend, Task
from . import bp, fail, ok

VALID_PRIORITY = {"high", "medium", "low"}
TITLE_MAX = 120
DESC_MAX = 1000


def _payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _board_ids():
    """当前用户所在的协作圈 id 集合。"""
    return {m.board_id for m in BoardMember.query.filter_by(user_id=current_user.id)}


def _user_brief(user):
    if user is None:
        return None
    return {
        "id": user.id,
        "label": user.label,
        "color": user.avatar_color,
        "initial": user.username[0] if user.username else "?",
    }


def _task_json(task):
    if task is None:
        return None
    return {
        "id": task.id,
        "title": task.title,
        "description": task.description or "",
        "status": task.status,
        "priority": task.priority,
        "assignee": _user_brief(task.assignee),
        "due_date": task.due_date.isoformat() if task.due_date else None,
    }


def _send_json(send):
    return {
        "send_id": send.id,
        "status": send.status,
        "status_label": send.status_label,
        "note": send.note or "",
        "sent_at": send.sent_text,
        "accepted_at": send.accepted_text,
        "sender": _user_brief(send.sender),
        "receiver": _user_brief(send.receiver),
        "task": _task_json(send.task),
    }


def _parse_date(value):
    if not value:
        return None
    return datetime.strptime(value, "%Y-%m-%d").date()


@bp.post("/cards")
@login_required
def send_card():
    """制作卡片并发给指定负责人，负责人必填。"""
    data = _payload()

    title = (data.get("title") or "").strip()
    if not title:
        return fail("标题不能为空")
    if len(title) > TITLE_MAX:
        return fail(f"标题最多 {TITLE_MAX} 个字符")

    description = (data.get("description") or "").strip()
    if len(description) > DESC_MAX:
        return fail(f"描述最多 {DESC_MAX} 个字符")

    priority = data.get("priority") or "medium"
    if priority not in VALID_PRIORITY:
        return fail("优先级只能是 high / medium / low")

    try:
        receiver_id = int(data.get("receiver_id"))
    except (TypeError, ValueError):
        return fail("必须选择负责人才能发送")

    board_ids = _board_ids()
    if not board_ids:
        return fail("你还没有加入任何协作圈")
    # 默认落在当前正在看的圈子；显式传 board_id 时必须是自己的圈
    board = current_board()
    board_id = board.id if board else ""
    if data.get("board_id"):
        board_id = str(data["board_id"]).strip().upper()
    if board_id not in board_ids:
        return fail("无权在该圈子发送卡片", status=403)

    if receiver_id == current_user.id:
        return fail("负责人不能是自己，给自己记任务请用“新建任务”")

    member = BoardMember.query.filter_by(board_id=board_id, user_id=receiver_id).first()
    if member is None:
        return fail("负责人不在这个协作圈里")

    try:
        due_date = _parse_date(data.get("due_date"))
    except ValueError:
        return fail("截止日期格式应为 YYYY-MM-DD")

    max_order = (
        db.session.query(db.func.max(Task.sort_order))
        .filter_by(board_id=board_id, status="todo")
        .scalar()
        or 0
    )

    task = Task(
        board_id=board_id,
        title=title,
        description=description or None,
        status="todo",
        priority=priority,
        assignee_id=receiver_id,
        creator_id=current_user.id,
        due_date=due_date,
        sort_order=max_order + 10,
    )
    db.session.add(task)
    db.session.flush()  # 先拿到 task.id 再建投递记录

    send = CardSend(
        task_id=task.id,
        board_id=board_id,
        sender_id=current_user.id,
        receiver_id=receiver_id,
        status="pending",
        note=(data.get("note") or "").strip() or None,
    )
    db.session.add(send)
    db.session.commit()

    return ok(_send_json(send), f"已发送给 {send.receiver.label}")


@bp.get("/cards/inbox")
@login_required
def my_inbox():
    """我收到的、还没签收的卡片。"""
    sends = (
        CardSend.query.filter_by(receiver_id=current_user.id, status="pending")
        .order_by(CardSend.sent_at.desc())
        .all()
    )
    return ok([_send_json(s) for s in sends])


@bp.get("/cards/sent")
@login_required
def my_sent():
    """我发出去的卡片，带签收状态。"""
    sends = (
        CardSend.query.filter_by(sender_id=current_user.id)
        .order_by(CardSend.sent_at.desc())
        .all()
    )
    return ok([_send_json(s) for s in sends])


@bp.post("/cards/<int:send_id>/accept")
@login_required
def accept_card(send_id):
    """接收人签收，签收后卡片进看板待办列。"""
    send = db.session.get(CardSend, send_id)
    if send is None:
        return fail("这张卡片不存在", status=404)
    if send.receiver_id != current_user.id:
        return fail("只有接收人能签收", status=403)
    if send.status != "pending":
        return fail("这张卡片已经处理过了")

    send.status = "accepted"
    send.accepted_at = datetime.now()
    if send.task is not None:
        send.task.status = "todo"
    db.session.commit()
    return ok(_send_json(send), "已签收，卡片放进看板了")


@bp.post("/cards/accept-all")
@login_required
def accept_all():
    """一次签收我收到的全部待签收卡片。"""
    pending = CardSend.query.filter_by(
        receiver_id=current_user.id, status="pending"
    ).all()
    if not pending:
        return fail("没有待签收的卡片")

    now = datetime.now()
    for send in pending:
        send.status = "accepted"
        send.accepted_at = now
        if send.task is not None:
            send.task.status = "todo"
    db.session.commit()
    return ok({"count": len(pending)}, f"已签收 {len(pending)} 张卡片")


@bp.patch("/cards/<int:send_id>")
@login_required
def update_card(send_id):
    """发送人在接收人签收前修改卡片。"""
    send = db.session.get(CardSend, send_id)
    if send is None:
        return fail("这张卡片不存在", status=404)
    if send.sender_id != current_user.id:
        return fail("只有发送人能修改", status=403)
    if send.status != "pending":
        return fail("对方已经签收，不能再改")
    task = send.task
    if task is None:
        return fail("卡片已被删除", status=404)

    data = _payload()

    if "title" in data:
        title = (data.get("title") or "").strip()
        if not title:
            return fail("标题不能为空")
        if len(title) > TITLE_MAX:
            return fail(f"标题最多 {TITLE_MAX} 个字符")
        task.title = title

    if "description" in data:
        description = (data.get("description") or "").strip()
        if len(description) > DESC_MAX:
            return fail(f"描述最多 {DESC_MAX} 个字符")
        task.description = description or None

    if "priority" in data:
        if data["priority"] not in VALID_PRIORITY:
            return fail("优先级只能是 high / medium / low")
        task.priority = data["priority"]

    if "due_date" in data:
        try:
            task.due_date = _parse_date(data.get("due_date"))
        except ValueError:
            return fail("截止日期格式应为 YYYY-MM-DD")

    if "receiver_id" in data:
        try:
            receiver_id = int(data["receiver_id"])
        except (TypeError, ValueError):
            return fail("负责人参数不合法")
        if receiver_id == current_user.id:
            return fail("负责人不能是自己")
        member = BoardMember.query.filter_by(
            board_id=send.board_id, user_id=receiver_id
        ).first()
        if member is None:
            return fail("负责人不在这个协作圈里")
        task.assignee_id = receiver_id
        send.receiver_id = receiver_id

    if "note" in data:
        send.note = (data.get("note") or "").strip() or None

    db.session.commit()
    return ok(_send_json(send), "卡片已更新")
