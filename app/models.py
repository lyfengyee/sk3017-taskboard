"""ORM 模型，与 database/schema.sql 一一对应。

注意：建表以 schema.sql 为准，模型只做映射，不要用 db.create_all() 建表，
否则枚举和注释会与脚本里写的不一致。
"""
from datetime import datetime

from flask_login import UserMixin

from .extensions import db


class User(UserMixin, db.Model):
    """用户：id 是 4 位唯一标识，username 允许重名。"""

    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(50), nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    email = db.Column(db.String(120))
    avatar_color = db.Column(db.String(7), nullable=False, default="#579dff")
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.now)

    def __repr__(self):
        return f"<User {self.username}#{self.id}>"

    @property
    def label(self):
        """界面上统一显示成 用户名#id。"""
        return f"{self.username}#{self.id}"


class Board(db.Model):
    """多人协作圈。

    id 是 3 位大写字母（如 QKB），和 4 位数字的用户 ID 一眼能区分；
    invite_code 是 6 位随机字母数字，一人可以加入多个圈。
    """

    __tablename__ = "boards"

    id = db.Column(db.String(3), primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255))
    owner_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    invite_code = db.Column(db.String(6), nullable=False, unique=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.now)

    owner = db.relationship("User", foreign_keys=[owner_id])
    members = db.relationship("BoardMember", back_populates="board", cascade="all, delete-orphan")


class BoardMember(db.Model):
    """协作圈成员，复合主键 (board_id, user_id)。"""

    __tablename__ = "board_members"

    board_id = db.Column(db.String(3), db.ForeignKey("boards.id"), primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), primary_key=True)
    role = db.Column(db.Enum("owner", "member"), nullable=False, default="member")
    joined_at = db.Column(db.DateTime, nullable=False, default=datetime.now)

    board = db.relationship("Board", back_populates="members")
    user = db.relationship("User")


class Task(db.Model):
    """待办事务（卡片）。"""

    __tablename__ = "tasks"

    id = db.Column(db.Integer, primary_key=True)
    board_id = db.Column(db.String(3), db.ForeignKey("boards.id"), nullable=False)
    title = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text)
    status = db.Column(db.Enum("todo", "doing", "done"), nullable=False, default="todo")
    priority = db.Column(db.Enum("high", "medium", "low"), nullable=False, default="medium")
    assignee_id = db.Column(db.Integer, db.ForeignKey("users.id"))
    creator_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    due_date = db.Column(db.Date)
    sort_order = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.now)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.now, onupdate=datetime.now)

    board = db.relationship("Board")
    assignee = db.relationship("User", foreign_keys=[assignee_id])
    creator = db.relationship("User", foreign_keys=[creator_id])

    # 状态与优先级的界面文案、样式类，模板里直接用，不在模板写 if
    STATUS_LABELS = {"todo": "待办", "doing": "进行中", "done": "已完成"}
    PRIORITY_LABELS = {"high": "高", "medium": "中", "low": "低"}
    PRIORITY_CLASSES = {"high": "chip-hi", "medium": "chip-mid", "low": "chip-low"}
    PRIORITY_DOTS = {"high": "dot-hi", "medium": "dot-mid", "low": "dot-low"}

    @property
    def status_label(self):
        return self.STATUS_LABELS.get(self.status, self.status)

    @property
    def priority_label(self):
        return self.PRIORITY_LABELS.get(self.priority, self.priority)

    @property
    def priority_class(self):
        return self.PRIORITY_CLASSES.get(self.priority, "chip-low")

    @property
    def priority_dot(self):
        return self.PRIORITY_DOTS.get(self.priority, "dot-low")

    @property
    def due_text(self):
        """卡片上的截止日期，没填就显示未定。"""
        return self.due_date.strftime("%m-%d") if self.due_date else "未定"



class CardSend(db.Model):
    """卡片投递记录。

    发送人把卡片发给接收人，先落一条 pending：卡片不进看板，只出现在接收人收件箱；
    接收人点签收后状态变 accepted，卡片才出现在看板列里。
    """

    __tablename__ = "card_sends"

    id = db.Column(db.Integer, primary_key=True)
    task_id = db.Column(
        db.Integer, db.ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False
    )
    board_id = db.Column(db.String(3), db.ForeignKey("boards.id"), nullable=False)
    sender_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    receiver_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    status = db.Column(
        db.Enum("pending", "accepted", "revoked"), nullable=False, default="pending"
    )
    note = db.Column(db.String(255))
    sent_at = db.Column(db.DateTime, nullable=False, default=datetime.now)
    accepted_at = db.Column(db.DateTime)

    task = db.relationship("Task")
    sender = db.relationship("User", foreign_keys=[sender_id])
    receiver = db.relationship("User", foreign_keys=[receiver_id])

    STATUS_LABELS = {"pending": "待签收", "accepted": "已签收", "revoked": "已撤回"}

    @property
    def status_label(self):
        return self.STATUS_LABELS.get(self.status, self.status)

    @property
    def sent_text(self):
        return self.sent_at.strftime("%m-%d %H:%M") if self.sent_at else ""

    @property
    def accepted_text(self):
        return self.accepted_at.strftime("%m-%d %H:%M") if self.accepted_at else ""
