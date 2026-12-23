"""계산 API 요청 한도."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from lotwise.ratelimit import MESSAGE, RateLimit


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def make(limit, clock):
    app = FastAPI()
    app.add_middleware(RateLimit, limit=limit, clock=clock)

    @app.post("/calc/x")
    def calc():
        return {"ok": True}

    @app.get("/health")
    def health():
        return {"status": "ok"}

    return TestClient(app)


def test_한도를_넘으면_429와_한국어_안내():
    clock = Clock()
    c = make(3, clock)
    assert [c.post("/calc/x").status_code for _ in range(3)] == [200, 200, 200]
    r = c.post("/calc/x")
    assert r.status_code == 429
    assert r.json()["detail"] == MESSAGE
    assert int(r.headers["Retry-After"]) >= 1


def test_1분이_지나면_다시_된다():
    clock = Clock()
    c = make(2, clock)
    c.post("/calc/x"); c.post("/calc/x")
    assert c.post("/calc/x").status_code == 429
    clock.t += 60
    assert c.post("/calc/x").status_code == 200


def test_계산_경로만_센다():
    clock = Clock()
    c = make(1, clock)
    c.post("/calc/x")
    assert all(c.get("/health").status_code == 200 for _ in range(5))


def test_0이면_끈다():
    c = make(0, Clock())
    assert all(c.post("/calc/x").status_code == 200 for _ in range(10))
