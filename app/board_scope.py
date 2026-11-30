"""当前协作圈上下文与圈子 ID / 邀请码生成。

一个用户可以加入多个圈子，当前在看哪个圈记在登录会话里（session["board_id"]），
所有页面和接口都从这里取"当前圈"，避免每处各写一份。

圈子 ID：3 位随机大写字母（和 4 位数字的用户 ID 一眼区分）
邀请码：6 位随机大小写字母 + 数字
"""
import random
import string

from flask import session
from flask_login import current_user

from .extensions import db
from .models import Board, BoardMember

SESSION_BOARD_KEY = "board_id"

BOARD_ID_ALPHABET = string.ascii_uppercase
INVITE_ALPHABET = string.ascii_letters + string.digits


def my_boards():
    """当前用户加入的全部圈子，按加入时间排。"""
    return (
        Board.query.join(BoardMember, BoardMember.board_id == Board.id)
        .filter(BoardMember.user_id == current_user.id)
        .order_by(BoardMember.joined_at, Board.id)
        .all()
    )


def current_board(boards=None):
    """当前圈：会话里记住的那个；不在自己的圈里就退回第一个。"""
    boards = my_boards() if boards is None else boards
    if not boards:
        return None
    picked = session.get(SESSION_BOARD_KEY)
    for board in boards:
        if board.id == picked:
            return board
    return boards[0]


def use_board(board):
    """把指定圈子设成当前圈。"""
    session[SESSION_BOARD_KEY] = board.id


def _unique_board_id():
    for _ in range(300):
        code = "".join(random.choice(BOARD_ID_ALPHABET) for _ in range(3))
        if db.session.get(Board, code) is None:
            return code
    raise RuntimeError("圈子 ID 生成失败")


def _unique_invite_code():
    """邀请码查重忽略大小写：join 时也按大小写不敏感匹配。"""
    for _ in range(300):
        code = "".join(random.choice(INVITE_ALPHABET) for _ in range(6))
        exists = (
            Board.query.filter(db.func.upper(Board.invite_code) == code.upper()).first()
        )
        if exists is None:
            return code
    raise RuntimeError("邀请码生成失败")


def create_board(name, owner_id):
    """新建圈子并把创建者记为圈主。"""
    board = Board(
        id=_unique_board_id(),
        name=name,
        owner_id=owner_id,
        invite_code=_unique_invite_code(),
    )
    db.session.add(board)
    db.session.flush()
    db.session.add(BoardMember(board_id=board.id, user_id=owner_id, role="owner"))
    db.session.commit()
    return board
