"""Add topic pricing and sandbox orders without modifying existing topics."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0012_topic_payments"
down_revision = "0011_recognition_history"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("topics", sa.Column("is_paid", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("topics", sa.Column("price_vnd", sa.Integer(), nullable=False, server_default="0"))
    op.create_check_constraint(
        "topic_price_check", "topics",
        "(NOT is_paid AND price_vnd = 0) OR (is_paid AND price_vnd BETWEEN 5000 AND 100000000)",
    )
    op.create_table(
        "payment_orders",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("order_ref", sa.String(32), nullable=False, unique=True),
        sa.Column("client_order_id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.user_id", ondelete="SET NULL")),
        sa.Column("topic_id", sa.BigInteger(), sa.ForeignKey("topics.topic_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("topic_name", sa.String(100), nullable=False),
        sa.Column("amount_vnd", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="PENDING"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True)),
        sa.Column("provider_transaction", sa.String(32), unique=True),
        sa.Column("response_code", sa.String(2)),
        sa.UniqueConstraint("user_id", "client_order_id", name="uq_payment_order_client"),
        sa.CheckConstraint("amount_vnd BETWEEN 5000 AND 100000000", name="payment_order_amount_check"),
        sa.CheckConstraint("status IN ('PENDING', 'PAID', 'FAILED')", name="payment_order_status_check"),
        sa.CheckConstraint(
            "(status = 'PAID' AND paid_at IS NOT NULL AND provider_transaction IS NOT NULL) "
            "OR (status != 'PAID' AND paid_at IS NULL AND provider_transaction IS NULL)",
            name="payment_order_confirmation_check",
        ),
    )
    op.create_index("ix_payment_orders_user_topic", "payment_orders", ["user_id", "topic_id", "created_at"])
    op.create_index("ix_payment_orders_topic", "payment_orders", ["topic_id"])
    op.create_index("ix_payment_orders_paid_at", "payment_orders", ["paid_at"])
    op.create_table(
        "topic_purchases",
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("topic_id", sa.BigInteger(), sa.ForeignKey("topics.topic_id", ondelete="RESTRICT"), primary_key=True),
        sa.Column("order_id", sa.BigInteger(), sa.ForeignKey("payment_orders.id", ondelete="RESTRICT"), nullable=False, unique=True),
        sa.Column("granted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS(SELECT 1 FROM payment_orders) OR EXISTS(SELECT 1 FROM topics WHERE is_paid)")):
        raise RuntimeError("Payment orders or VIP topics exist. Keep their data before downgrading.")
    op.drop_table("topic_purchases")
    op.drop_table("payment_orders")
    op.drop_constraint("topic_price_check", "topics", type_="check")
    op.drop_column("topics", "price_vnd")
    op.drop_column("topics", "is_paid")
