from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Schedule(Base):
    """One uploaded Excel file. Exactly one schedule is active at a time."""

    __tablename__ = "schedules"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    filename: Mapped[str] = mapped_column(String(255))
    stored_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    # {"sessions": int, "groups": int, "courses": int, "warnings": [...]}
    stats: Mapped[dict] = mapped_column(JSON, default=dict)

    sessions: Mapped[list["ClassSession"]] = relationship(
        back_populates="schedule", cascade="all, delete-orphan", passive_deletes=True
    )


class ClassSession(Base):
    """A single occurrence: one class, for one (group, subgroup), in one week parity."""

    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    schedule_id: Mapped[int] = mapped_column(ForeignKey("schedules.id", ondelete="CASCADE"), index=True)

    day: Mapped[int] = mapped_column(Integer)  # 0 = Monday
    slot: Mapped[int] = mapped_column(Integer)  # index into the schedule's ordered slot list
    start: Mapped[str] = mapped_column(String(5))  # "08:00"
    end: Mapped[str] = mapped_column(String(5))  # "10:00"
    week: Mapped[str] = mapped_column(String(4))  # "odd" (impar) | "even" (par)

    year: Mapped[str] = mapped_column(String(20), default="")
    specialization: Mapped[str] = mapped_column(String(50), default="")
    group_code: Mapped[str] = mapped_column(String(30), index=True)
    subgroup: Mapped[str] = mapped_column(String(10), default="")

    course: Mapped[str] = mapped_column(String(120), index=True)
    kind: Mapped[str] = mapped_column(String(2))  # C, L, P, S, O(ther)
    room: Mapped[str] = mapped_column(String(80), default="")
    professor: Mapped[str] = mapped_column(String(160), default="")
    raw: Mapped[str] = mapped_column(Text, default="")

    # Stable identity across re-uploads (no week, no DB ids): day|start|group|subgroup|course|kind
    key: Mapped[str] = mapped_column(String(300), index=True)

    schedule: Mapped[Schedule] = relationship(back_populates="sessions")

    __table_args__ = (Index("ix_sessions_slot_lookup", "schedule_id", "week", "day", "start"),)


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    group_code: Mapped[str | None] = mapped_column(String(30), nullable=True)
    subgroup: Mapped[str | None] = mapped_column(String(10), nullable=True)
    theme: Mapped[str] = mapped_column(String(10), default="system")  # system | light | dark
    # Lock keys "COURSE|KIND" — locked classes can't be swapped or pulled from other groups.
    locked: Mapped[list] = mapped_column(JSON, default=list)
    # Session keys (day|start|group|subgroup|course|kind) of specific activities marked
    # "prezență obligatorie": they stay with the native group and nothing may overlap them.
    mandatory: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    overrides: Mapped[list["Override"]] = relationship(
        back_populates="profile", cascade="all, delete-orphan", passive_deletes=True, order_by="Override.id"
    )


class Override(Base):
    """A cross-scheduling decision.

    * ``swap``  – attend ``target`` instead of the native ``source`` occurrence.
    * ``extra`` – additionally attend ``target`` (supplementary / make-up session).

    Sessions are referenced by their natural key + week (not DB ids) so overrides
    survive re-uploading a corrected schedule file.
    """

    __tablename__ = "overrides"

    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    action: Mapped[str] = mapped_column(String(10))  # swap | extra
    source_key: Mapped[str | None] = mapped_column(String(300), nullable=True)
    source_week: Mapped[str | None] = mapped_column(String(4), nullable=True)
    target_key: Mapped[str] = mapped_column(String(300))
    target_week: Mapped[str] = mapped_column(String(4))
    # "Prezență obligatorie" on the moved/added class: the change is locked in place —
    # it can't be undone or replaced until unmarked, and nothing may overlap it.
    mandatory: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    profile: Mapped[Profile] = relationship(back_populates="overrides")


class Notification(Base):
    """In-app message for one profile, e.g. "a new timetable revision changed these classes"."""

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30), default="schedule_update")
    title: Mapped[str] = mapped_column(String(200))
    # schedule_update: {"schedule_id", "schedule_name", "changes": [...], "reset": {...}}
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
