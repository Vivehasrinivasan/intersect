from sqlalchemy.orm import Session
from . import config
from src.modules.coordination.store import Office, office_engine
from src.shared.database import engine


def office_db():
    with Session(office_engine()) as db:
        yield db


def prepare(field_engine=engine, manager_engine=None):
    if field_engine.url.database != "bdm":
        raise RuntimeError("The field connection must use the bdm database")
    Office.metadata.create_all(manager_engine if manager_engine is not None else office_engine())


if __name__ == "__main__":
    try:
        prepare()
    except Exception as exc:
        raise SystemExit(f"Check the manager and bdm URLs and database access ({type(exc).__name__}).") from None
    print("Manager schema ready.")
