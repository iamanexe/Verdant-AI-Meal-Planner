from datetime import date, datetime

from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class FoodLog(Base):
    __tablename__ = "food_logs"
    __table_args__ = (
        Index("ix_food_logs_user_date_id", "user_id", "log_date", "id"),
        UniqueConstraint("user_id", "log_date", "sample_key", name="uq_food_logs_sample"),
        CheckConstraint("calories >= 0 AND protein >= 0 AND carbs >= 0 AND fat >= 0"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    log_date: Mapped[date]
    name: Mapped[str] = mapped_column(String(120))
    serving: Mapped[str] = mapped_column(String(80))
    calories: Mapped[int]
    protein: Mapped[float]
    carbs: Mapped[float]
    fat: Mapped[float]
    sample_key: Mapped[str | None] = mapped_column(String(32))


class NutritionProfile(Base):
    __tablename__ = "nutrition_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    settings: Mapped[dict] = mapped_column(JSONB)


class StoredPlan(Base):
    __tablename__ = "meal_plans"
    __table_args__ = (Index("ix_meal_plans_user_id_id", "user_id", "id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    content: Mapped[dict] = mapped_column(JSONB)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ShoppingCheck(Base):
    __tablename__ = "shopping_checks"

    plan_id: Mapped[int] = mapped_column(ForeignKey("meal_plans.id", ondelete="CASCADE"), primary_key=True)
    item_id: Mapped[int] = mapped_column(primary_key=True)
    checked: Mapped[bool]
