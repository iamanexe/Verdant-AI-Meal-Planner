"""Create accounts and food logs."""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "food_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("log_date", sa.Date(), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("serving", sa.String(80), nullable=False),
        sa.Column("calories", sa.Integer(), nullable=False),
        sa.Column("protein", sa.Float(), nullable=False),
        sa.Column("carbs", sa.Float(), nullable=False),
        sa.Column("fat", sa.Float(), nullable=False),
        sa.Column("sample_key", sa.String(32)),
        sa.UniqueConstraint("user_id", "log_date", "sample_key", name="uq_food_logs_sample"),
        sa.CheckConstraint("calories >= 0 AND protein >= 0 AND carbs >= 0 AND fat >= 0"),
    )
    op.create_index("ix_food_logs_user_date_id", "food_logs", ["user_id", "log_date", "id"])


def downgrade():
    op.drop_table("food_logs")
    op.drop_table("users")
