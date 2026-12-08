import os
import tempfile
from pathlib import Path

import pytest

# Configure an isolated data directory before the app modules are imported.
_tmp = tempfile.mkdtemp(prefix="orar-test-")
os.environ["DATA_DIR"] = _tmp
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["AUTO_CHECK_HOURS"] = "0"
os.environ["STATIC_DIR"] = str(Path(_tmp) / "no-static")

FIXTURE = Path(__file__).parent / "fixtures" / "ORAR_SEM_1_IESC_rev_4.xlsx"


@pytest.fixture(scope="session")
def xlsx_bytes() -> bytes:
    return FIXTURE.read_bytes()


@pytest.fixture()
def client(xlsx_bytes):
    from fastapi.testclient import TestClient

    from app.database import Base, engine
    from app.main import app
    from app.services import _cache

    Base.metadata.drop_all(engine)
    _cache.clear()
    with TestClient(app) as c:
        r = c.post("/api/schedules", files={"file": ("orar.xlsx", xlsx_bytes)})
        assert r.status_code == 201, r.text
        yield c
