"""任务增删改接口。

权限：
- 任务必须属于当前用户所在的协作圈
- 圈主：本圈任何卡片都能改、能删（看板模块里替成员收拾卡片）
- 普通成员：负责人是自己才能改；没分配负责人的任务圈内成员都能改
"""
from datetime import datetime

from flask import request
from flask_login import current_user, login_required

from ..board_scope import current_board
from ..extensions import db
from ..models import Board, BoardMember, Task
from . import bp, fail, ok

VALID_STATUS = {"todo", "doing", "done"}
VALID_PRIORITY = {"high", "medium", "low"}
TITLE_MAX = 120
DESC_MAX = 1000
BATCH_MAX = 100


def _payload():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _board_ids():
    """当前用户所在的协作圈 id 集合。"""
    return {m.board_id for m in BoardMember.query.filter_by(user_id=current_user.id)}


def _owned_board_ids():
    """当前用户当圈主的协作圈 id 集合。"""
    return {b.id for b in Board.query.filter_by(owner_id=current_user.id)}


def _can_edit(task, owned_board_ids):
    """圈主能改本圈任何卡片；普通成员只能改自己负责的、或者还没分配负责人的。"""
    if task.assignee_id is None or task.assignee_id == current_user.id:
        return True
    return task.board_id in owned_board_ids


NO_PERMISSION_EDIT = "只能编辑自己负责的任务，圈主可以改本圈所有卡片"
NO_PERMISSION_DELETE = "只能删除自己负责的任务，圈主可以删本圈所有卡片"
NO_PERMISSION_MOVE = "只能移动自己负责的任务，圈主可以移动本圈所有卡片"


def _task_json(task):
    return {
        "id": task.id,
        "board_id": task.board_id,
        "title": task.title,
        "description": task.description or "",
        "status": task.status,
        "priority": task.priority,
        "assignee": (
            {"id": task.assignee.id, "label": task.assignee.label, "color": task.assignee.avatar_color,
             "initial": task.assignee.username[0]}
            if task.assignee else None
        ),
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "sort_order": task.sort_order,
    }


def _parse_date(value):
    """空值返回 None，格式不对抛 ValueError。"""
    if not value:
        return None
    return datetime.strptime(value, "%Y-%m-%d").date()


def _check_assignee(value, board_id):
    """校验负责人：必须是本圈成员。返回 (id, 错误信息)。"""
    if value in (None, "", 0, "0"):
        return None, None
    try:
        uid = int(value)
    except (TypeError, ValueError):
        return None, "负责人参数不合法"
    exists = BoardMember.query.filter_by(board_id=board_id, user_id=uid).first()
    if exists is None:
        return None, "负责人不在这个协作圈里"
    return uid, None


def _validate_common(data):
    """校验并返回 (title, status, priority, description, 错误)。"""
    title = (data.get("title") or "").strip()
    if not title:
        return None, None, None, None, "标题不能为空"
    if len(title) > TITLE_MAX:
        return None, None, None, None, f"标题最多 {TITLE_MAX} 个字符"

    description = (data.get("description") or "").strip()
    if len(description) > DESC_MAX:
        return None, None, None, None, f"描述最多 {DESC_MAX} 个字符"

    status = data.get("status") or "todo"
    if status not in VALID_STATUS:
        return None, None, None, None, "状态只能是 todo / doing / done"

    priority = data.get("priority") or "medium"
    if priority not in VALID_PRIORITY:
        return None, None, None, None, "优先级只能是 high / medium / low"

    return title, status, priority, description, None


@bp.post("/tasks")
@login_required
def create_task():
    data = _payload()
    title, status, priority, description, error = _validate_common(data)
    if error:
        return fail(error)

    board_ids = _board_ids()
    if not board_ids:
        return fail("你还没有加入任何协作圈")
    # 默认落在当前正在看的圈子；显式传 board_id 时必须是自己的圈
    board = current_board()
    board_id = board.id if board else ""
    if data.get("board_id"):
        board_id = str(data["board_id"]).strip().upper()
    if board_id not in board_ids:
        return fail("无权在该圈子创建任务", status=403)

    # 不传负责人就默认自己，这样新建的任务立刻落在"我能编辑"的范围内；
    # 显式传 null 表示暂不分配，会进收件箱
    assignee_id, error = _check_assignee(
        data.get("assignee_id", current_user.id), board_id
    )
    if error:
        return fail(error)

    try:
        due_date = _parse_date(data.get("due_date"))
    except ValueError:
        return fail("截止日期格式应为 YYYY-MM-DD")

    max_order = (
        db.session.query(db.func.max(Task.sort_order))
        .filter_by(board_id=board_id, status=status)
        .scalar()
        or 0
    )

    task = Task(
        board_id=board_id,
        title=title,
        description=description or None,
        status=status,
        priority=priority,
        assignee_id=assignee_id,
        creator_id=current_user.id,
        due_date=due_date,
        sort_order=max_order + 10,
    )
    db.session.add(task)
    db.session.commit()
    return ok(_task_json(task), "创建成功")


@bp.patch("/tasks/<int:task_id>")
@login_required
def update_task(task_id):
    task = db.session.get(Task, task_id)
    if task is None:
        return fail("任务不存在", status=404)
    if task.board_id not in _board_ids():
        return fail("无权访问该任务", status=403)
    if not _can_edit(task, _owned_board_ids()):
        return fail(NO_PERMISSION_EDIT, status=403)

    data = _payload()

    # 只更新传了的字段，支持拖拽时只传 status
    if "title" in data or "status" in data or "priority" in data or "description" in data:
        title, status, priority, description, error = _validate_common({
            "title": data.get("title", task.title),
            "status": data.get("status", task.status),
            "priority": data.get("priority", task.priority),
            "description": data.get("description", task.description),
        })
        if error:
            return fail(error)
        task.title = title
        task.description = description or None
        task.status = status
        task.priority = priority

    if "assignee_id" in data:
        assignee_id, error = _check_assignee(data.get("assignee_id"), task.board_id)
        if error:
            return fail(error)
        task.assignee_id = assignee_id

    if "due_date" in data:
        try:
            task.due_date = _parse_date(data.get("due_date"))
        except ValueError:
            return fail("截止日期格式应为 YYYY-MM-DD")

    if "sort_order" in data:
        try:
            task.sort_order = int(data["sort_order"])
        except (TypeError, ValueError):
            return fail("排序值不合法")

    db.session.commit()
    return ok(_task_json(task), "已保存")


@bp.delete("/tasks/<int:task_id>")
@login_required
def delete_task(task_id):
    task = db.session.get(Task, task_id)
    if task is None:
        return fail("任务不存在", status=404)
    if task.board_id not in _board_ids():
        return fail("无权访问该任务", status=403)
    if not _can_edit(task, _owned_board_ids()):
        return fail(NO_PERMISSION_DELETE, status=403)

    db.session.delete(task)
    db.session.commit()
    return ok({"id": task_id}, "已删除")


@bp.delete("/tasks/batch")
@login_required
def batch_delete_tasks():
    """批量删除。不存在或没权限的任务不动，返回逐条结果。"""
    raw_ids = _payload().get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        return fail("请先选中要删除的任务")
    if len(raw_ids) > BATCH_MAX:
        return fail(f"一次最多删除 {BATCH_MAX} 个任务")

    ids = []
    for item in raw_ids:
        try:
            ids.append(int(item))
        except (TypeError, ValueError):
            return fail("任务 ID 不合法")

    board_ids = _board_ids()
    owned_board_ids = _owned_board_ids()
    deleted, skipped = [], []
    for tid in dict.fromkeys(ids):  # 去重，重复 id 只处理一次
        task = db.session.get(Task, tid)
        if task is None:
            skipped.append({"id": tid, "reason": "任务不存在"})
        elif task.board_id not in board_ids:
            skipped.append({"id": tid, "reason": "无权访问该任务"})
        elif not _can_edit(task, owned_board_ids):
            skipped.append({"id": tid, "reason": NO_PERMISSION_DELETE})
        else:
            db.session.delete(task)
            deleted.append(tid)

    db.session.commit()
    msg = f"已删除 {len(deleted)} 个任务"
    if skipped:
        msg += f"，{len(skipped)} 个没删掉"
    return ok({"deleted": deleted, "skipped": skipped}, msg)


@bp.put("/tasks/reorder")
@login_required
def reorder_tasks():
    """按前端给的列顺序重写 sort_order，顺带处理跨列改状态。

    请求：{"columns": [{"status": "todo", "ids": [3, 1]}, {"status": "doing", "ids": [5]}]}
    一列里传多少个 id，就按数组顺序排成 10、20、30…
    """
    columns = _payload().get("columns")
    if not isinstance(columns, list) or not columns:
        return fail("缺少排序数据")

    board_ids = _board_ids()
    owned_board_ids = _owned_board_ids()
    updated, skipped = 0, []

    for col in columns:
        if not isinstance(col, dict):
            return fail("排序数据格式不对")
        status = col.get("status")
        if status not in VALID_STATUS:
            return fail("状态只能是 todo / doing / done")
        ids = col.get("ids")
        if not isinstance(ids, list):
            return fail("排序数据格式不对")

        order = 0
        for raw in ids:
            try:
                tid = int(raw)
            except (TypeError, ValueError):
                return fail("任务 ID 不合法")
            order += 10

            task = db.session.get(Task, tid)
            if task is None:
                skipped.append({"id": tid, "reason": "任务不存在"})
                continue
            if task.board_id not in board_ids:
                skipped.append({"id": tid, "reason": "无权访问该任务"})
                continue
            if not _can_edit(task, owned_board_ids):
                skipped.append({"id": tid, "reason": NO_PERMISSION_MOVE})
                continue

            task.status = status
            task.sort_order = order
            updated += 1

    db.session.commit()
    msg = f"已保存 {updated} 张卡片的位置"
    if skipped:
        msg += f"，{len(skipped)} 张没动"
    return ok({"updated": updated, "skipped": skipped}, msg)
