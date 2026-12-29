import threading
import webbrowser

import uvicorn


class Server(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets)
        if self.started:
            threading.Thread(target=webbrowser.open, args=("http://127.0.0.1:8079",), daemon=True).start()


if __name__ == "__main__":
    try:
        from sqlalchemy import select
        from office.database import prepare, config
        from office.application import create_app
        from src.shared.database import Rep, engine

        if not (config.ROOT.parent / "frontend/dist/index.html").exists():
            raise SystemExit("Build the manager frontend first.")
        with engine.connect() as connection:
            connection.execute(select(Rep.code).limit(1))
        prepare()
        app = create_app(local=True)
    except Exception as exc:
        raise SystemExit(f"Check manager/backend/.env, database names (manager and bdm) and access ({type(exc).__name__}).") from None
    Server(uvicorn.Config(app, host="127.0.0.1", port=8079, proxy_headers=False)).run()
