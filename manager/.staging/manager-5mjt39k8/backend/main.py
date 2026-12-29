import sys
from pathlib import Path

root = Path(__file__).resolve().parent
if not (root / "src").is_dir():
    sys.path.insert(0, str(root.parent.parent / "bdm/backend"))

from src.shared.startup import hosted_app


def load_app():
    from office.application import create_app
    from office.database import office_engine

    office_engine()  # Validate the Manager database setting without opening a connection.
    return create_app()


app = hosted_app(load_app, "manager")
