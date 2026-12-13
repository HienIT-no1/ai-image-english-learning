"""Persist recognized words next to the image they came from."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0011_recognition_history"
down_revision = "0010_user_management"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("images", sa.Column("recognition_detections", postgresql.JSONB(), nullable=True))
    op.create_index("ix_images_user_image_id", "images", ["user_id", "image_id"])


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM images WHERE recognition_detections IS NOT NULL)")):
        raise RuntimeError("Recognition history exists; preserve the stored detections before downgrading.")
    op.drop_index("ix_images_user_image_id", table_name="images")
    op.drop_column("images", "recognition_detections")
