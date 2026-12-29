from certifi import where
from sqlalchemy import JSON, String, create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, Session
from sqlalchemy.pool import NullPool

from .config import settings
from .startup import ConfigurationError


def postgres_engine(uri=None, expected=None, *, pooled=False):
    try:
        url = make_url(settings.database_url.get_secret_value() if uri is None else uri)
    except (ArgumentError, ValueError, TypeError):
        raise ConfigurationError("Set the database environment variable to a PostgreSQL connection URI.") from None
    if url.drivername not in ("postgres", "postgresql", "postgresql+psycopg") or not url.host:
        raise ConfigurationError("The database environment variable must identify a PostgreSQL server.")
    if expected and url.database != expected:
        raise ConfigurationError(f"Use the PostgreSQL database named {expected}.")
    query = dict(url.query)
    query.setdefault("connect_timeout", "10")
    query["sslmode"] = "verify-full"
    query.setdefault("sslrootcert", where())
    pool_options = dict(pool_size=2, max_overflow=2, pool_pre_ping=True, pool_recycle=300) if pooled else dict(poolclass=NullPool)
    return create_engine(url.set(drivername="postgresql+psycopg", query=query),
                         hide_parameters=True, **pool_options)


engine = postgres_engine()


class Base(DeclarativeBase):
    pass


class Rep(Base):
    __tablename__ = "reps"
    code: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str]
    territory: Mapped[str]


class Outlet(Base):
    __tablename__ = "outlets"
    code: Mapped[str] = mapped_column(String, primary_key=True)
    rep: Mapped[str] = mapped_column(index=True)
    data: Mapped[dict] = mapped_column(JSON)


class Plan(Base):
    __tablename__ = "plans"
    rep: Mapped[str] = mapped_column(primary_key=True)
    week: Mapped[str] = mapped_column(primary_key=True)
    revision: Mapped[int] = mapped_column(default=0)
    days: Mapped[dict] = mapped_column(JSON)


class Event(Base):
    __tablename__ = "events"
    rep: Mapped[str] = mapped_column(primary_key=True)
    id: Mapped[str] = mapped_column(primary_key=True)
    kind: Mapped[str]
    received: Mapped[str]
    payload: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)


class LiveCheckIn(Base):
    __tablename__ = "live_check_ins"
    rep: Mapped[str] = mapped_column(primary_key=True)
    code: Mapped[str]
    started: Mapped[str]
    day: Mapped[str]
    expires: Mapped[str]
    fix: Mapped[dict] = mapped_column(JSON)
    pin: Mapped[list | None] = mapped_column(JSON, nullable=False)
    identity: Mapped[str]


def database():
    with Session(engine) as session:
        yield session
