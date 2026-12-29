"""Run both builds on loopback against disposable test databases for browser checks."""
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
import uvicorn
from sqlalchemy import create_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conftest import apps, visits, planning, coordination

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        field_engine = create_engine("sqlite:///" + folder + "/field.db")
        office_engine = create_engine("sqlite:///" + folder + "/office.db")
        field, manager = apps(field_engine, office_engine)
        visits.office_engine = planning.office_engine = coordination.office_engine = lambda: office_engine
        options = dict(host="127.0.0.1", proxy_headers=False, log_level="warning")
        threading.Thread(target=uvicorn.run, args=(field,), kwargs=dict(port=8198, **options), daemon=True).start()
        server = uvicorn.Server(uvicorn.Config(manager, port=8199, **options))
        worker = threading.Thread(target=server.run, daemon=True)
        worker.start()
        try:
            result = subprocess.run(["node", Path(__file__).with_name("browser.cjs").resolve()], cwd=folder, timeout=140)
        finally:
            server.should_exit = True
            worker.join(5)
        office_engine.dispose()
        field_engine.dispose()
        sys.exit(result.returncode)
