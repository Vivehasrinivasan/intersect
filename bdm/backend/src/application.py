from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import SQLAlchemyError
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .modules.auth import routes as auth
from .modules.planning import routes as planning
from .modules.visits import routes as visits
from .modules.visits import live
from .modules.visits.middleware import register_shop_code_middleware
from .modules.coordination import routes as coordination
from .modules.maps import routes as maps
from .shared.config import settings
from .shared.startup import ConfigurationError, add_health, configuration_unavailable, database_unavailable


def create_app(*, local_accounts=False):
    dropdown_login = local_accounts or settings.allow_dropdown_login
    signing_key = settings.session_secret.get_secret_value()
    if len(signing_key) < 32 or (not dropdown_login and not settings.password_hashes):
        raise ConfigurationError("Set SESSION_SECRET and PASSWORD_HASHES for hosted sign-in.")

    app = FastAPI(title="Intersect", docs_url=None, redoc_url=None)
    app.state.local_accounts = local_accounts
    app.state.dropdown_login = dropdown_login
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(SessionMiddleware, secret_key="local:" + signing_key if local_accounts else signing_key,
                       max_age=43200,
                       session_cookie="beatline_local" if local_accounts else "session",
                       https_only=True, same_site="strict")
    if local_accounts:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    app.add_exception_handler(SQLAlchemyError, database_unavailable)
    app.add_exception_handler(ConfigurationError, configuration_unavailable)
    add_health(app, "bdm")

    @app.middleware("http")
    async def protect_api(request: Request, call_next):
        if not request.url.path.startswith("/api/"):
            response = await call_next(request)
            if request.url.path in ("/sw.js", "/index.html", "/"):
                response.headers["Cache-Control"] = "no-cache"
            return response
        if local_accounts and (not request.client or request.client.host != "127.0.0.1"):
            return JSONResponse({"detail": "Open Intersect on this laptop."}, 403)
        if request.method != "GET" and request.headers.get("X-Beatline") != "1":
            return JSONResponse({"detail": "Invalid client"}, 403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    register_shop_code_middleware(app)

    app.include_router(auth.router, prefix="/api")
    app.include_router(visits.router, prefix="/api")
    app.include_router(live.router, prefix="/api")
    app.include_router(planning.router, prefix="/api")
    app.include_router(coordination.router, prefix="/api")
    app.include_router(maps.router, prefix="/api")
    dist = Path(__file__).resolve().parents[2] / "frontend/dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app
