"""Add private nutrition profiles and meal plans."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "nutrition_profiles",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("settings", JSONB(), nullable=False),
    )
    op.create_table(
        "meal_plans",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content", JSONB(), nullable=False),
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_meal_plans_user_id_id", "meal_plans", ["user_id", "id"])
    op.create_table(
        "shopping_checks",
        sa.Column("plan_id", sa.Integer(), sa.ForeignKey("meal_plans.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("item_id", sa.Integer(), primary_key=True),
        sa.Column("checked", sa.Boolean(), nullable=False),
    )


def downgrade():
    op.drop_table("shopping_checks")
    op.drop_table("meal_plans")
    op.drop_table("nutrition_profiles")
