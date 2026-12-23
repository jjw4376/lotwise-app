"""계산 API 요청 한도. 공개 서버가 한 곳의 반복 호출로 느려지지 않도록 IP마다 1분에 보낼 수 있는 요청 수를 제한한다.

- 한도는 환경변수 LOTWISE_RATE_PER_MIN (기본 120, 0이면 끔).
- 서버 메모리에만 세고, IP는 기록(로그)에 남기지 않는다. 서버가 여러 대가 되면 대수만큼 한도가 늘어난다.
- 클라우드 프록시 뒤에서는 uvicorn을 --proxy-headers로 띄워야 실제 사용자 IP로 센다.
"""
from __future__ import annotations

import os
import time
from collections import deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

WINDOW = 60.0
MESSAGE = "요청이 너무 많습니다. 1분 뒤에 다시 시도하세요."


def limit_per_minute() -> int:
    try:
        return max(0, int(os.environ.get("LOTWISE_RATE_PER_MIN", "120")))
    except ValueError:
        return 120


class RateLimit(BaseHTTPMiddleware):
    def __init__(self, app, prefix: str = "/calc", limit: int | None = None, clock=time.monotonic):
        super().__init__(app)
        self.prefix = prefix
        self.limit = limit_per_minute() if limit is None else limit
        self.clock = clock
        self.hits: dict[str, deque[float]] = {}
        self.last_sweep = clock()

    def _sweep(self, now: float) -> None:
        # 오래된 IP를 지워 메모리가 계속 늘지 않게 한다
        if now - self.last_sweep < WINDOW:
            return
        self.last_sweep = now
        for ip in [ip for ip, q in self.hits.items() if not q or now - q[-1] >= WINDOW]:
            del self.hits[ip]

    async def dispatch(self, request: Request, call_next):
        if self.limit == 0 or request.method == "OPTIONS" or not request.url.path.startswith(self.prefix):
            return await call_next(request)
        now = self.clock()
        self._sweep(now)
        ip = request.client.host if request.client else "unknown"
        q = self.hits.setdefault(ip, deque())
        while q and now - q[0] >= WINDOW:
            q.popleft()
        if len(q) >= self.limit:
            retry = max(1, int(WINDOW - (now - q[0])) + 1)
            return JSONResponse({"detail": MESSAGE}, status_code=429, headers={"Retry-After": str(retry)})
        q.append(now)
        return await call_next(request)
