import threading
import webbrowser

import uvicorn


class Server(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        if self.started:
            threading.Thread(target=webbrowser.open, args=("http://127.0.0.1:8079",), daemon=True).start()


if __name__ == "__main__":
    startup_check = "manager configuration"
    try:
        from sqlalchemy.orm import Session
        from office.database import prepare, config, office_db, office_engine
        from office.application import create_app
        from src.shared.database import database, engine, postgres_engine

        if not (config.ROOT.parent / "frontend/dist/index.html").exists():
            raise SystemExit("Build the manager frontend first.")
        startup_check = "BDM database configuration"
        field_engine = postgres_engine(engine.url, "bdm", pooled=True)
        startup_check = "Manager database configuration"
        manager_engine = postgres_engine(office_engine().url, "manager", pooled=True)
        startup_check = "Manager application"
        app = create_app(local=True)
    except Exception as exc:
        raise SystemExit(f"Could not start Manager during {startup_check} ({type(exc).__name__}).") from None
    def field_session():
        with Session(field_engine) as session:
            yield session

    schema_lock = threading.Lock()
    schema_ready = threading.Event()

    def manager_session():
        # Serve the web app even if Neon is unavailable. A failed schema check is
        # retried on the next workspace request, while concurrent requests share it.
        if not schema_ready.is_set():
            with schema_lock:
                if not schema_ready.is_set():
                    prepare(field_engine, manager_engine)
                    schema_ready.set()
        with Session(manager_engine) as session:
            yield session

    app.dependency_overrides[database] = field_session
    app.dependency_overrides[office_db] = manager_session
    try:
        Server(uvicorn.Config(app, host="127.0.0.1", port=8079, proxy_headers=False)).run()
    finally:
        manager_engine.dispose()
        field_engine.dispose()
