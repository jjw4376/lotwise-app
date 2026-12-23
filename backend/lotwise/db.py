"""DB 연결. 주소는 환경변수 LOTWISE_DB_URL (기본: backend/lotwise.db)."""
from __future__ import annotations

import os
from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

DEFAULT_URL = "sqlite:///./lotwise.db"


def database_url() -> str:
    return os.environ.get("LOTWISE_DB_URL", DEFAULT_URL)


def make_engine(url: str | None = None, **kwargs) -> Engine:
    url = url or database_url()
    if url.startswith("sqlite"):
        kwargs.setdefault("connect_args", {"check_same_thread": False})
    engine = create_engine(url, **kwargs)
    if url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _fk_on(dbapi_conn, _):  # SQLite는 외래키 검사가 기본으로 꺼져 있다
            dbapi_conn.execute("PRAGMA foreign_keys=ON")
    return engine


SessionLocal = sessionmaker(bind=make_engine(), expire_on_commit=False)


def get_session() -> Iterator[Session]:
    with SessionLocal() as session:
        yield session
