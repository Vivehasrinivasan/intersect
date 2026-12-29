from secrets import token_urlsafe
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.sessions import SessionMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import config
from .overview.routes import router as overview
from .actions.routes import router as actions
from .actions.cover_routes import router as cover
from .visits.evidence import router as evidence
from .visits.live import router as live
from src.modules.auth.password import matches
from src.shared.startup import ConfigurationError, add_health, configuration_unavailable, database_unavailable


class Credentials(BaseModel):
    password: str = Field(default="", max_length=256)


def authenticated(request: Request):
    if request.session.get("manager") != "M001":
        raise HTTPException(401, "Sign in as manager")


def create_app(*, local=False):
    passwordless = local or config.PASSWORDLESS
    if not local and (len(config.SECRET) < 32 or (not passwordless and not config.PASSWORD)):
        raise ConfigurationError("Configure MANAGER_SESSION_SECRET and MANAGER_PASSWORD_HASH.")
    app = FastAPI(title="Intersect Manager", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(SessionMiddleware, secret_key=token_urlsafe(48) if local else config.SECRET,
                       session_cookie="beatline_manager_local" if local else "beatline_manager",
                       max_age=43200, same_site="strict", https_only=True)
    if local:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.middleware("http")
    async def protect(request: Request, call_next):
        if local and (not request.client or request.client.host != "127.0.0.1"):
            return JSONResponse({"detail": "Open on this laptop"}, 403)
        if request.method != "GET" and request.headers.get("X-Beatline") != "1":
            return JSONResponse({"detail": "Invalid client"}, 403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "private, no-store"
        elif request.url.path in ("/", "/index.html"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    app.add_exception_handler(SQLAlchemyError, database_unavailable)
    app.add_exception_handler(ConfigurationError, configuration_unavailable)
    add_health(app, "manager")

    @app.get("/api/account")
    def account(request: Request):
        return dict(local=passwordless, name=config.NAME if passwordless or request.session.get("manager") else "Manager",
                    signedIn=request.session.get("manager") == "M001")

    @app.post("/api/login")
    def login(body: Credentials, request: Request):
        if not passwordless and not matches(body.password, config.PASSWORD):
            raise HTTPException(401, "Check the manager password")
        request.session.clear()
        request.session["manager"] = "M001"
        return account(request)

    @app.post("/api/logout")
    def logout(request: Request):
        request.session.clear()
        return {"ok": True}

    for router in (overview, actions, cover, evidence, live):
        app.include_router(router, prefix="/api", dependencies=[Depends(authenticated)])
    dist = config.ROOT.parent / "frontend/dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app
