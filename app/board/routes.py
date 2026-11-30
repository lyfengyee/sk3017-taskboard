"""看板页面路由。

查询当前用户所在协作圈的任务，按状态分列、按截止日期分组后交给模板渲染。
"""
from datetime import date, timedelta

from flask import render_template
from flask_login import current_user, login_required

from ..extensions import db
from ..models import Board, BoardMember, CardSend, Task
from . import bp

COLUMNS = [("todo", "待办"), ("doing", "进行中"), ("done", "已完成")]


def _current_board():
    """当前用户所在的第一个协作圈，没有就返回 None。"""
    return (
        Board.query.join(BoardMember, BoardMember.board_id == Board.id)
        .filter(BoardMember.user_id == current_user.id)
        .order_by(Board.id)
        .first()
    )


def _plan_groups(tasks):
    """把未完成的任务按截止日期分成 今天 / 明天 / 之后 三组。"""
    today = date.today()
    tomorrow = today + timedelta(days=1)
    groups = [
        {"label": "今天", "show_date": today, "tasks": []},
        {"label": "明天", "show_date": tomorrow, "tasks": []},
        {"label": "之后", "show_date": None, "tasks": []},
    ]
    for task in tasks:
        if task.due_date is None or task.status == "done":
            continue
        if task.due_date <= today:
            groups[0]["tasks"].append(task)
        elif task.due_date == tomorrow:
            groups[1]["tasks"].append(task)
        else:
            groups[2]["tasks"].append(task)
    return groups


@bp.get("/board")
@login_required
def index():
    board = _current_board()
    if board is None:
        return render_template(
            "board/index.html",
            board=None,
            columns=[],
            inbox=[],
            incoming=[],
            plans=[],
            members=[],
        )

    # 还没签收的卡片不进看板，只在收件箱里等接收人确认
    pending_task_ids = db.session.query(CardSend.task_id).filter(
        CardSend.status == "pending"
    )
    tasks = (
        Task.query.filter(Task.board_id == board.id, ~Task.id.in_(pending_task_ids))
        .order_by(Task.sort_order, Task.id)
        .all()
    )

    by_status = {key: [] for key, _ in COLUMNS}
    for task in tasks:
        by_status.setdefault(task.status, []).append(task)

    columns = [
        {"status": key, "title": title, "tasks": by_status.get(key, [])}
        for key, title in COLUMNS
    ]

    # 我收到的、还没签收的卡片
    incoming = (
        CardSend.query.filter_by(receiver_id=current_user.id, status="pending")
        .order_by(CardSend.sent_at.desc())
        .all()
    )

    return render_template(
        "board/index.html",
        board=board,
        columns=columns,
        # 没分配负责人的任务算待整理，放收件箱
        inbox=[t for t in tasks if t.assignee_id is None],
        incoming=incoming,
        plans=_plan_groups(tasks),
        members=[m.user for m in board.members],
        total=len(tasks),
    )
