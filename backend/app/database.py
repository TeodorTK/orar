from collections.abc import Iterator

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from . import config

_is_sqlite = config.DATABASE_URL.startswith("sqlite")

engine = create_engine(
    config.DATABASE_URL,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    pool_pre_ping=True,
)

if _is_sqlite:

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from . import models  # noqa: F401  (register models)

    try:
        Base.metadata.create_all(bind=engine)
    except OperationalError as exc:  # another worker created the tables first
        if "already exists" not in str(exc):
            raise
    _add_missing_columns()


# Columns added after the first release. `create_all` never alters existing tables,
# so databases created by an older version get them here.
_LATE_COLUMNS = {
    "profiles": {"mandatory": "JSON DEFAULT '[]'"},
    "overrides": {"mandatory": "BOOLEAN DEFAULT FALSE"},
}


def _add_missing_columns() -> None:
    insp = inspect(engine)
    for table, columns in _LATE_COLUMNS.items():
        if not insp.has_table(table):
            continue
        existing = {c["name"] for c in insp.get_columns(table)}
        for name, ddl in columns.items():
            if name in existing:
                continue
            try:
                with engine.begin() as conn:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))
            except OperationalError as exc:  # another worker added it first
                if "duplicate column" not in str(exc).lower():
                    raise
