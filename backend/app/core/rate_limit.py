from __future__ import annotations

import ipaddress
import math
import re
import threading
import time
from collections import OrderedDict, deque
from collections.abc import Mapping

_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})

# Tier limits: (max_requests, window_seconds)
RATE_LIMIT_TIERS: dict[str, tuple[int, int]] = {
    "auth": (10, 60),
    "write_heavy": (20, 60),
    "interactive": (60, 60),
    "general": (180, 60),
}

_INTERACTIVE_PATH_RE = re.compile(
    r"^/api/v1/(?:"
    r"tasks/[^/]+/check"
    r"|attempts/[^/]+/(?:submit-part1|finalize)"
    r"|variants/(?:generate-preview|swap-task)"
    r")$"
)
_WRITE_HEAVY_PATH_RE = re.compile(
    r"^/api/v1/variants(?:/[^/]+/attempts)?$"
)


def _parse_valid_ip(raw: str | None) -> str | None:
    if not raw:
        return None
    candidate = raw.split(",", 1)[0].strip()
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def is_loopback_peer(peer_host: str | None) -> bool:
    if not peer_host:
        return False
    host = peer_host.strip().lower()
    if host in _LOOPBACK_HOSTS:
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def resolve_client_ip(
    peer_host: str | None,
    headers: Mapping[str, str],
    *,
    trust_cloudflare_headers: bool,
) -> str:
    """Resolve client IP safely; ignore proxy headers unless peer is loopback and trusted."""
    fallback = (peer_host or "unknown").strip() or "unknown"
    if not trust_cloudflare_headers or not is_loopback_peer(peer_host):
        return fallback

    cf_ip = _parse_valid_ip(headers.get("cf-connecting-ip"))
    if cf_ip is not None:
        return cf_ip

    xff_ip = _parse_valid_ip(headers.get("x-forwarded-for"))
    if xff_ip is not None:
        return xff_ip

    return fallback


def is_trusted_https(
    scheme: str,
    peer_host: str | None,
    headers: Mapping[str, str],
    *,
    trust_cloudflare_headers: bool,
) -> bool:
    if scheme.lower() == "https":
        return True
    if trust_cloudflare_headers and is_loopback_peer(peer_host):
        xfp = headers.get("x-forwarded-proto", "").split(",", 1)[0].strip().lower()
        if xfp == "https":
            return True
    return False


def classify_rate_limit_tier(method: str, path: str) -> str:
    upper_method = method.upper()
    if upper_method == "POST":
        if path in (
            "/api/v1/auth/login",
            "/api/v1/auth/register",
            "/api/v1/auth/forgot-password",
            "/api/v1/auth/reset-password",
        ):
            return "auth"
        if _WRITE_HEAVY_PATH_RE.match(path):
            return "write_heavy"
        if _INTERACTIVE_PATH_RE.match(path):
            return "interactive"
    return "general"


class SlidingWindowRateLimiter:
    """Thread-safe bounded sliding-window rate limiter using monotonic timestamps."""

    def __init__(
        self,
        *,
        max_keys: int = 10_000,
        prune_interval_seconds: float = 30.0,
    ) -> None:
        self._max_keys = max(1, max_keys)
        self._prune_interval = prune_interval_seconds
        self._lock = threading.Lock()
        self._buckets: OrderedDict[str, tuple[deque[float], int]] = OrderedDict()
        self._last_prune = time.monotonic()

    def tracked_keys_count(self) -> int:
        with self._lock:
            return len(self._buckets)

    def _prune_expired(self, now: float) -> None:
        expired_keys: list[str] = []
        for key, (timestamps, window_seconds) in self._buckets.items():
            cutoff = now - window_seconds
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if not timestamps:
                expired_keys.append(key)
        for key in expired_keys:
            del self._buckets[key]
        self._last_prune = now

    def check(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            if (now - self._last_prune) >= self._prune_interval or len(self._buckets) > self._max_keys:
                self._prune_expired(now)

            entry = self._buckets.get(key)
            if entry is None:
                while len(self._buckets) >= self._max_keys:
                    self._buckets.popitem(last=False)
                timestamps: deque[float] = deque()
                self._buckets[key] = (timestamps, window_seconds)
            else:
                timestamps, _prev_window = entry
                self._buckets.move_to_end(key)
                self._buckets[key] = (timestamps, window_seconds)

            cutoff = now - window_seconds
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()

            if len(timestamps) >= limit:
                oldest = timestamps[0]
                retry_after = max(1, int(math.ceil((oldest + window_seconds) - now)))
                return False, retry_after

            timestamps.append(now)
            return True, 0
