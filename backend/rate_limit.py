"""In-process rate limiter. Single worker only."""
import time
from collections import deque
from fastapi import HTTPException, Request

_WINDOW_SECONDS = 600.0
_DEFAULT_MAX = 10

_hits: dict[str, deque[float]] = {}


def check_rate_limit(request: Request, scope: str, max_hits: int = _DEFAULT_MAX):
    ip = request.client.host if request.client else "unknown"
    key = f"{scope}:{ip}"
    now = time.monotonic()
    q = _hits.get(key)
    if q is None:
        q = _hits[key] = deque()
    while q and now - q[0] > _WINDOW_SECONDS:
        q.popleft()
    if len(q) >= max_hits:
        raise HTTPException(429, "Too many tries. Wait a few minutes.")
    q.append(now)
