from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    campus_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="student")  # student | lab_assistant | admin
    department: Mapped[str] = mapped_column(String(120), nullable=False, default="Computer Science & Engineering")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    loan_duration_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=48)
    daily_fine_rate: Mapped[float] = mapped_column(Float, nullable=False, default=50.0)
    max_active_loans: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    assets: Mapped[list["Asset"]] = relationship("Asset", back_populates="category")


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), nullable=False)
    location: Mapped[str] = mapped_column(String(150), nullable=False, default="Main Engineering Lab")
    serial_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    total_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    available_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    maintenance_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_composite: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_retired: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    asset_qr_token: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    category: Mapped["Category"] = relationship("Category", back_populates="assets")
    kit_components: Mapped[list["KitComponent"]] = relationship(
        "KitComponent",
        back_populates="parent_asset",
        cascade="all, delete-orphan",
    )


class KitComponent(Base):
    __tablename__ = "kit_components"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    parent_asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    part_code: Mapped[str] = mapped_column(String(64), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_critical: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    parent_asset: Mapped["Asset"] = relationship("Asset", back_populates="kit_components")


class Reservation(Base):
    __tablename__ = "reservations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ACTIVE")  # ACTIVE | FULFILLED | CANCELLED | EXPIRED
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="DIRECT")  # DIRECT | WAITLIST_PROMOTED
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    fulfilled_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    asset: Mapped["Asset"] = relationship("Asset")
    user: Mapped["User"] = relationship("User")


class WaitlistEntry(Base):
    __tablename__ = "waitlist_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="WAITING")  # WAITING | PROMOTED | CANCELLED
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    promoted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    asset: Mapped["Asset"] = relationship("Asset")
    user: Mapped["User"] = relationship("User")


class Loan(Base):
    __tablename__ = "loans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    asset_id: Mapped[int] = mapped_column(ForeignKey("assets.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    issued_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    returned_to_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    reservation_id: Mapped[Optional[int]] = mapped_column(ForeignKey("reservations.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="ISSUED")  # ISSUED | RETURNED | DAMAGED
    issued_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    returned_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    checkout_photo_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    checkin_photo_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    checkout_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    return_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    component_checklist_json: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    has_damage: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    asset: Mapped["Asset"] = relationship("Asset")
    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])
    issued_by: Mapped["User"] = relationship("User", foreign_keys=[issued_by_id])
    returned_to: Mapped[Optional["User"]] = relationship("User", foreign_keys=[returned_to_id])


class Fine(Base):
    __tablename__ = "fines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    loan_id: Mapped[int] = mapped_column(ForeignKey("loans.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="INR")
    reason: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="UNPAID")  # UNPAID | WAIVER_REQUESTED | WAIVED | PAID
    waiver_request_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    waived_by_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    waiver_decision_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    loan: Mapped["Loan"] = relationship("Loan")
    user: Mapped["User"] = relationship("User", foreign_keys=[user_id])
    waived_by: Mapped[Optional["User"]] = relationship("User", foreign_keys=[waived_by_id])


class AuditLog(Base):
    """Append-only immutable audit log for every state transition."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    actor_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    actor_name: Mapped[str] = mapped_column(String(150), nullable=False, default="System")
    actor_role: Mapped[str] = mapped_column(String(32), nullable=False, default="system")
    before_snapshot: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    after_snapshot: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    metadata_json: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False, index=True)
