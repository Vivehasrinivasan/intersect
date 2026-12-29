"""Run the built single-origin application on this Windows workstation."""
from argparse import ArgumentParser
import json
import threading
import webbrowser
from getpass import getpass
from pathlib import Path
from secrets import token_hex, token_urlsafe

import uvicorn
from dotenv import set_key
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from src.modules.auth.password import encode
from src.shared.config import ROOT, settings
from src.shared.database import Rep, database, engine, postgres_engine


def save_passwords(codes):
    password = getpass("Choose a password (at least 12 characters): ")
    if not 12 <= len(password) <= 256 or password != getpass("Repeat password: "):
        raise SystemExit("Passwords must match and be 12–256 characters.")
    hashes = {code: encode(password, token_hex(16)) for code in codes}
    set_key(ROOT / ".env", "PASSWORD_HASHES", json.dumps(hashes))
    settings.password_hashes = hashes


def ensure_session_secret():
    if len(settings.session_secret.get_secret_value()) < 32:
        secret = token_urlsafe(48)
        set_key(ROOT / ".env", "SESSION_SECRET", secret)
        settings.session_secret = SecretStr(secret)


def configure_all_logins():
    with Session(engine) as db:
        codes = list(db.scalars(select(Rep.code).where(Rep.territory != "").order_by(Rep.code)))
    if not codes:
        raise SystemExit("No assigned BDM accounts found. Import the source CSVs first.")
    print(f"Set one password for {len(codes)} imported BDM accounts.")
    save_passwords(codes)
    ensure_session_secret()
    print(f"Password saved for {len(codes)} BDMs. Restart Intersect to apply it.")


class LocalServer(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        if self.started:
            threading.Thread(target=webbrowser.open, args=("http://127.0.0.1:8078",), daemon=True).start()


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--set-all-passwords", action="store_true")
    args = parser.parse_args()
    try:
        if args.set_all_passwords:
            configure_all_logins()
            raise SystemExit(0)
        if not (Path(__file__).resolve().parents[1] / "frontend/dist/index.html").exists():
            raise SystemExit("Build the frontend first. See bdm/README.md.")
        ensure_session_secret()
    except SQLAlchemyError as error:
        raise SystemExit(f"Unable to check the BDM assignment ({type(error).__name__}).") from None

    from src.application import create_app
    settings._pool_local_connections = True
    field_engine = postgres_engine(engine.url, "bdm", pooled=True)
    app = create_app(local_accounts=True)

    def field_session():
        with Session(field_engine) as session:
            yield session

    app.dependency_overrides[database] = field_session
    try:
        LocalServer(uvicorn.Config(app, host="127.0.0.1", port=8078, proxy_headers=False)).run()
    finally:
        field_engine.dispose()
