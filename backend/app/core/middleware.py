from __future__ import annotations

import json
from collections.abc import MutableMapping
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import Settings
from app.core.rate_limit import (
    RATE_LIMIT_TIERS,
    SlidingWindowRateLimiter,
    classify_rate_limit_tier,
    is_trusted_https,
    resolve_client_ip,
)

_STRICT_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https:; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)

_DOCS_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "img-src 'self' data: https://fastapi.tiangolo.com; "
    "font-src 'self' data: https://cdn.jsdelivr.net; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'"
)


def _headers_from_scope(scope: Scope) -> dict[str, str]:
    raw_headers = scope.get("headers") or []
    result: dict[str, str] = {}
    for k, v in raw_headers:
        result[k.decode("latin-1").lower()] = v.decode("latin-1")
    return result


def _peer_host_from_scope(scope: Scope) -> str | None:
    client = scope.get("client")
    if client and len(client) >= 1:
        return str(client[0])
    return None


async def _send_json_error(
    send: Send,
    *,
    status_code: int,
    detail: str,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
) -> None:
    body = json.dumps({"detail": detail}, ensure_ascii=False).encode("utf-8")
    headers: list[tuple[bytes, bytes]] = [
        (b"content-type", b"application/json; charset=utf-8"),
        (b"content-length", str(len(body)).encode("ascii")),
    ]
    if extra_headers:
        headers.extend(extra_headers)
    await send(
        {
            "type": "http.response.start",
            "status": status_code,
            "headers": headers,
        }
    )
    await send(
        {
            "type": "http.response.body",
            "body": body,
            "more_body": False,
        }
    )


class _BodyTooLargeError(Exception):
    pass


class RequestSizeLimitMiddleware:
    """ASGI middleware enforcing a hard cap on declared or streamed request bodies."""

    def __init__(self, app: ASGIApp, *, max_body_bytes: int) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = _headers_from_scope(scope)
        content_length_raw = headers.get("content-length")
        if content_length_raw is not None:
            try:
                if int(content_length_raw) > self.max_body_bytes:
                    await _send_json_error(
                        send,
                        status_code=413,
                        detail="Размер запроса превышает допустимый лимит (256 КБ).",
                    )
                    return
            except ValueError:
                await _send_json_error(
                    send,
                    status_code=400,
                    detail="Некорректный заголовок Content-Length.",
                )
                return

        bytes_received = 0
        response_started = False
        buffered_messages: list[Message] = []

        async def _limited_receive() -> Message:
            nonlocal bytes_received
            message = await receive()
            if message["type"] == "http.request":
                chunk = message.get("body", b"")
                bytes_received += len(chunk)
                if bytes_received > self.max_body_bytes:
                    raise _BodyTooLargeError
            return message

        async def _tracked_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            # Pre-read for bodies without Content-Length only when chunked/streamed requests occur
            if content_length_raw is None and scope.get("method", "GET") in (
                "POST",
                "PUT",
                "PATCH",
            ):
                while True:
                    msg = await _limited_receive()
                    buffered_messages.append(msg)
                    if msg["type"] != "http.request" or not msg.get("more_body", False):
                        break

                idx = 0

                async def _replay_receive() -> Message:
                    nonlocal idx
                    if idx < len(buffered_messages):
                        item = buffered_messages[idx]
                        idx += 1
                        return item
                    return await receive()

                await self.app(scope, _replay_receive, _tracked_send)
            else:
                await self.app(scope, _limited_receive, _tracked_send)
        except _BodyTooLargeError:
            if not response_started:
                await _send_json_error(
                    send,
                    status_code=413,
                    detail="Размер запроса превышает допустимый лимит (256 КБ).",
                )


class RateLimitMiddleware:
    """ASGI tiered per-IP sliding-window rate limiter for /api/* routes."""

    def __init__(
        self,
        app: ASGIApp,
        *,
        limiter: SlidingWindowRateLimiter,
        app_settings: Settings,
    ) -> None:
        self.app = app
        self.limiter = limiter
        self.settings = app_settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not self.settings.rate_limit_enabled:
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        if not path.startswith("/api/"):
            await self.app(scope, receive, send)
            return

        method: str = scope.get("method", "GET")
        if method.upper() == "OPTIONS":
            await self.app(scope, receive, send)
            return

        headers = _headers_from_scope(scope)
        peer_host = _peer_host_from_scope(scope)
        client_ip = resolve_client_ip(
            peer_host,
            headers,
            trust_cloudflare_headers=self.settings.trust_cloudflare_headers,
        )
        tier = classify_rate_limit_tier(method, path)
        limit, window_seconds = RATE_LIMIT_TIERS[tier]
        bucket_key = f"{tier}:{client_ip}"
        allowed, retry_after = self.limiter.check(bucket_key, limit, window_seconds)

        if not allowed:
            await _send_json_error(
                send,
                status_code=429,
                detail="Слишком много запросов. Повторите попытку позже.",
                extra_headers=[(b"retry-after", str(retry_after).encode("ascii"))],
            )
            return

        await self.app(scope, receive, send)


class SecurityHeadersMiddleware:
    """ASGI middleware attaching hardened HTTP security headers to every response."""

    def __init__(self, app: ASGIApp, *, app_settings: Settings) -> None:
        self.app = app
        self.settings = app_settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        req_headers = _headers_from_scope(scope)
        peer_host = _peer_host_from_scope(scope)
        scheme: str = scope.get("scheme", "http")
        use_hsts = self.settings.app_env == "production" or is_trusted_https(
            scheme,
            peer_host,
            req_headers,
            trust_cloudflare_headers=self.settings.trust_cloudflare_headers,
        )
        csp_value = (
            _DOCS_CSP
            if (self.settings.enable_docs and path in ("/docs", "/redoc", "/openapi.json"))
            else _STRICT_CSP
        )

        async def _send_with_headers(message: MutableMapping[str, Any]) -> None:
            if message["type"] == "http.response.start":
                raw_headers: list[tuple[bytes, bytes]] = list(message.get("headers") or [])
                existing_names = {k.lower() for k, _ in raw_headers}

                def _add(name: str, value: str) -> None:
                    b_name = name.lower().encode("latin-1")
                    if b_name not in existing_names:
                        raw_headers.append((b_name, value.encode("latin-1")))
                        existing_names.add(b_name)

                _add("x-content-type-options", "nosniff")
                _add("x-frame-options", "DENY")
                _add("referrer-policy", "strict-origin-when-cross-origin")
                _add("permissions-policy", "camera=(), microphone=(), geolocation=()")
                _add("content-security-policy", csp_value)
                if use_hsts:
                    _add("strict-transport-security", "max-age=31536000; includeSubDomains")

                message["headers"] = raw_headers
            await send(message)

        await self.app(scope, receive, _send_with_headers)
