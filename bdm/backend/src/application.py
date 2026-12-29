from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import OperationalError
from starlette.middleware.sessions import SessionMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .modules.auth import routes as auth
from .modules.planning import routes as planning
from .modules.visits import routes as visits
from .shared.config import settings


def create_app(*, local_accounts=False):
    signing_key = settings.session_secret.get_secret_value()
    if len(signing_key) < 32 or (not local_accounts and not settings.password_hashes):
        raise RuntimeError("Set SESSION_SECRET and PASSWORD_HASHES for hosted sign-in.")

    app = FastAPI(title="Intersect", docs_url=None, redoc_url=None)
    app.state.local_accounts = local_accounts
    app.add_middleware(SessionMiddleware, secret_key="local:" + signing_key if local_accounts else signing_key,
                       max_age=43200,
                       session_cookie="beatline_local" if local_accounts else "session",
                       https_only=True, same_site="strict")
    if local_accounts:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.exception_handler(OperationalError)
    async def database_unavailable(request, exc):
        return JSONResponse({"detail": "Database unavailable. Try again shortly."}, 503)

    @app.middleware("http")
    async def protect_api(request: Request, call_next):
        if not request.url.path.startswith("/api/"):
            return await call_next(request)
        if local_accounts and (not request.client or request.client.host != "127.0.0.1"):
            return JSONResponse({"detail": "Open Intersect on this laptop."}, 403)
        if request.method != "GET" and request.headers.get("X-Beatline") != "1":
            return JSONResponse({"detail": "Invalid client"}, 403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    app.include_router(auth.router, prefix="/api")
    app.include_router(visits.router, prefix="/api")
    app.include_router(planning.router, prefix="/api")
    dist = Path(__file__).resolve().parents[2] / "frontend/dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app
