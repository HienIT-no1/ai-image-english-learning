"""Track when pending orders were last queried at the gateway."""
from alembic import op
import sqlalchemy as sa

revision = "0013_payment_status_lookup"
down_revision = "0012_topic_payments"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("payment_orders", sa.Column("last_query_at", sa.DateTime(timezone=True)))


def downgrade():
    op.drop_column("payment_orders", "last_query_at")
