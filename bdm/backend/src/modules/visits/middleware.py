"""Middleware and rules that auto-cancel on-site visits on shop/card code mismatch."""
import json
from starlette.requests import Request
from starlette.responses import Response

from ...shared.config import settings
from ...shared.database import Outlet
from .location import MAX_ACCURACY_M, MAX_CAPTURE_OFFSET_S, REVIEW_RADIUS_M


def check_card_mismatch(card_value: str, shop_code: str, db) -> str | None:
    """Return a cancellation reason if the entered card/code does not match the outlet."""
    raw = card_value.strip()
    if not raw:
        return None
    expected = settings.shop_cards.get(shop_code)
    if expected is not None and raw != expected:
        return "Shop card code does not match this outlet."
    if raw in settings.shop_cards.values() and raw != expected:
        return "This card belongs to another counter."
    normalized = raw.upper()
    if normalized != shop_code.upper():
        other = db.get(Outlet, normalized)
        if other is not None and other.code != shop_code:
            return "Entered shop code belongs to a different outlet."
    return None


def auto_cancel_result(shop: dict, reason: str, assessed) -> dict:
    """Build a persisted receipt marking the visit auto-cancelled."""
    return dict(
        status="Auto-cancelled",
        cancelled=True,
        cancel_reason=reason,
        card="Mismatch",
        proximity="Unavailable",
        ambiguous=bool(shop["nearby"] or shop["shared"]),
        metres=None,
        location_snapshot=dict(
            pin=shop["pin"],
            assessed_at=assessed.isoformat(),
            rule_version=1,
            radius_m=REVIEW_RADIUS_M,
            max_accuracy_m=MAX_ACCURACY_M,
            max_offset_s=MAX_CAPTURE_OFFSET_S,
        ),
    )


def register_shop_code_middleware(app):
    """Tag auto-cancelled visit sync responses from the code-mismatch rule."""

    @app.middleware("http")
    async def shop_code_guard(request: Request, call_next):
        response = await call_next(request)
        if (request.method != "POST" or request.url.path != "/api/sync" or
                response.status_code != 200 or
                "application/json" not in response.headers.get("content-type", "")):
            return response
        chunks = []
        async for chunk in response.body_iterator:
            chunks.append(chunk)
        body = b"".join(chunks)
        headers = dict(response.headers)
        headers.pop("content-length", None)
        try:
            payload = json.loads(body)
            if isinstance(payload, dict) and (payload.get("result") or {}).get("cancelled"):
                headers["X-Visit-Auto-Cancelled"] = "1"
        except (ValueError, TypeError):
            pass
        return Response(content=body, status_code=response.status_code,
                        headers=headers, media_type=response.media_type)
