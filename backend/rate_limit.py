"""In-process rate limiter. Single worker only."""
import time
from collections import deque
from threading import Lock
from fastapi import HTTPException, Request

_lock = Lock()
_WINDOW_SECONDS = 600.0
_DEFAULT_MAX = 10

_last_cleanup = 0.0
_hits: dict[str, deque[float]] = {}


def check_rate_limit(request: Request, scope: str, max_hits: int = _DEFAULT_MAX):
    ip = request.client.host if request.client else "unknown"
    check_bucket(f"{scope}:{ip}", max_hits)


def check_bucket(key: str, max_hits: int):
    global _last_cleanup
    with _lock:
        now = time.monotonic()
        if now - _last_cleanup >= _WINDOW_SECONDS:
            for expired in [k for k, times in _hits.items() if not times or now - times[-1] > _WINDOW_SECONDS]:
                del _hits[expired]
            _last_cleanup = now
        q = _hits.get(key)
        if q is None:
            q = _hits[key] = deque()
        while q and now - q[0] > _WINDOW_SECONDS:
            q.popleft()
        if len(q) >= max_hits:
            raise HTTPException(429, "Too many tries. Wait a few minutes.")
        q.append(now)
