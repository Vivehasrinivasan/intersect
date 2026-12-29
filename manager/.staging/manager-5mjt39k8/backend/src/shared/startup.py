"""Keep the hosted API reachable when its deployment configuration is incomplete."""
import logging
from collections.abc import Callable

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from pydantic_settings import SettingsError
from sqlalchemy.exc import OperationalError, SQLAlchemyError, TimeoutError


logger = logging.getLogger("intersect")
NO_CACHE = {"Cache-Control": "private, no-store"}


class ConfigurationError(RuntimeError):
    """A deployment error with a fixed message that contains no setting values."""


async def configuration_unavailable(request: Request, error: ConfigurationError):
    logger.error("Intersect configuration: %s", error)
    return JSONResponse({"detail": "This service needs deployment setup. Contact your administrator.",
                         "code": "SETUP_REQUIRED"}, 503, headers=NO_CACHE)


async def database_unavailable(request: Request, error: SQLAlchemyError):
    sqlstate = getattr(getattr(error, "orig", None), "sqlstate", None)
    route = getattr(request.scope.get("route"), "path", "API")
    logger.warning("Intersect database error on %s (%s, SQLSTATE %s)", route, type(error).__name__, sqlstate or "unknown")
    if sqlstate in {"42P01", "42703", "42501", "28P01", "3D000"}:
        return JSONResponse({"detail": "The database needs deployment setup. Contact your administrator.",
                             "code": "SETUP_REQUIRED"}, 503, headers=NO_CACHE)
    if isinstance(error, (OperationalError, TimeoutError)):
        return JSONResponse({"detail": "The database is temporarily unavailable. Try again shortly.",
                             "code": "DATABASE_UNAVAILABLE"}, 503, headers=NO_CACHE)
    return JSONResponse({"detail": "The database request failed. Try again or contact your administrator.",
                         "code": "DATABASE_ERROR"}, 500, headers=NO_CACHE)


def add_health(app: FastAPI, service: str):
    @app.get("/api/health", include_in_schema=False)
    def health():
        return JSONResponse({"service": service, "status": "ready"}, headers=NO_CACHE)


def hosted_app(create: Callable[[], FastAPI], service: str) -> FastAPI:
    try:
        return create()
    except ConfigurationError as error:
        logger.error("Intersect %s startup: %s", service, error)
    except (SettingsError, ValidationError):
        logger.error("Intersect %s startup: invalid settings. Check the server environment variable formats.", service)

    unavailable = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @unavailable.api_route("/api/{path:path}", methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
    def setup_required(path: str):
        return JSONResponse({"service": service, "detail": "This service needs deployment setup. Contact your administrator.",
                             "code": "SETUP_REQUIRED"}, 503, headers=NO_CACHE)

    return unavailable
