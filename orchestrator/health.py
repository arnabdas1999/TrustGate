"""Flagsmith Feature Health: TrustGate reports the flag it found as unhealthy, and healthy again
once the approved repair is verified. Opt-in, and never in the way of an investigation.

- FEATURE_HEALTH_WEBHOOK_URL (API container, .env): the URL Flagsmith generates for a "Webhook"
  provider (Project Settings > Feature Health). Unset or empty: nothing is sent. The URL is the
  credential, so it is never logged.
- Body, per Flagsmith's WebhookEvent schema: feature, status ("healthy" | "unhealthy"),
  environment (the environment's name), reason.text_blocks and reason.url_blocks. Flagsmith
  answers 400 to a reason without url_blocks (an empty list is fine), though its schema marks
  both optional (checked against api.flagsmith.com, Nov 28).
- A failed POST (timeout, HTTP error) is logged without the URL and ignored: health is a report,
  not part of the repair. The eval ran without it.
"""
from __future__ import annotations

import logging
import os
from collections.abc import Callable, Mapping, Sequence
from typing import Any

import httpx

log = logging.getLogger("trustgate.health")

HEALTHY, UNHEALTHY = "healthy", "unhealthy"
TIMEOUT_S = 5.0


def health_event(feature: str, status: str, environment: str, title: str,
                 text: str) -> dict[str, Any]:
    if status not in (HEALTHY, UNHEALTHY):
        raise ValueError(f"unknown feature health status {status!r}")
    return {"feature": feature, "status": status, "environment": environment,
            "reason": {"text_blocks": [{"title": title, "text": text}], "url_blocks": []}}


class FeatureHealth:
    """Posts WebhookEvents to one Flagsmith Feature Health webhook."""

    def __init__(self, url: str, post: Callable[..., Any] | None = None):
        self._url = url
        self._post = post or httpx.post

    def report(self, features: Sequence[str], status: str, environment: str, title: str,
               text: str) -> int:
        """One event per feature. Returns how many Flagsmith accepted; never raises."""
        sent = 0
        for feature in features:
            try:
                body = health_event(feature, status, environment, title, text)
                resp = self._post(self._url, json=body, timeout=TIMEOUT_S)
                code = getattr(resp, "status_code", 0)
                if 200 <= code < 300:
                    sent += 1
                    log.warning("feature health: %s marked %s in %s", feature, status,
                                environment)
                else:
                    log.warning("feature health: %s %s in %s refused: HTTP %s", feature,
                                status, environment, code)
            except Exception as exc:  # noqa: BLE001 (a report must never break the lifecycle)
                log.warning("feature health: %s %s in %s not sent: %s", feature, status,
                            environment, type(exc).__name__)
        return sent


def health_from_env(env: Mapping[str, str] | None = None) -> FeatureHealth | None:
    e = os.environ if env is None else env
    url = e.get("FEATURE_HEALTH_WEBHOOK_URL", "").strip()
    return FeatureHealth(url) if url else None
