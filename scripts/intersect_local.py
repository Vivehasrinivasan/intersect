"""Install and run both Intersect workspaces on Windows."""

import msvcrt
import os
import shutil
import socket
import subprocess
import sys
import time
import webbrowser
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from secrets import token_urlsafe

ROOT = Path(__file__).resolve().parents[1]
APPS = (
    ("bdm", 8078, "Intersect · Field sales", "SESSION_SECRET"),
    ("manager", 8079, "Intersect · Manager", "MANAGER_SESSION_SECRET"),
)
LOCAL_KEYS = {
    "DATABASE_URL", "BDM_DATABASE_URL", "MANAGER_DATABASE_URL", "BEATLINE_OFFICE",
    "SESSION_SECRET", "PASSWORD_HASHES", "MANAGER_SESSION_SECRET", "MANAGER_PASSWORD_HASH", "MANAGER_NAME",
    "SHOP_CARDS", "CSV_DIRECTORY", "CLOSED_MONTH", "STOPS_PER_DAY", "RECOVERY_SHARE",
}


def python_for(role):
    return ROOT / role / "backend/.venv/Scripts/python.exe"


def run(command, folder, env=None):
    if subprocess.run(command, cwd=folder, env=env).returncode:
        raise SystemExit(f"The step for {folder.relative_to(ROOT)} failed. Check the message above and retry.")


def configure_files():
    for role, _, _, secret_key in APPS:
        backend = ROOT / role / "backend"
        template = (backend / ".env.example").read_text(encoding="utf-8")
        try:
            with (backend / ".env").open("x", encoding="utf-8") as output:
                output.write(template.replace(f"\n{secret_key}=\n", f"\n{secret_key}={token_urlsafe(48)}\n"))
            print(f"Created {role}/backend/.env", flush=True)
        except FileExistsError:
            pass


def install():
    configure_files()
    node = shutil.which("node")
    npm = shutil.which("npm.cmd")
    if not node or not npm:
        raise SystemExit("Install Node.js 20.19+ (20.x) or 22.12+, then run initial_intersect.cmd again.")
    version = subprocess.check_output([node, "--version"], text=True).strip()
    major, minor = map(int, version.lstrip("v").split(".")[:2])
    if (major, minor) < (22, 12) and not (major == 20 and minor >= 19):
        raise SystemExit("Intersect setup requires Node.js 20.19+ (20.x) or 22.12+.")
    install_env = os.environ.copy()
    install_env.pop("NODE_ENV", None)
    for role, _, _, _ in APPS:
        backend = ROOT / role / "backend"
        frontend = ROOT / role / "frontend"
        python = python_for(role)
        print(f"Preparing the {role} workspace...", flush=True)
        if not python.is_file():
            run([sys.executable, "-m", "venv", ".venv"], backend)
        run([python, "-m", "pip", "--disable-pip-version-check", "install", "-r", "requirements.txt"], backend)
        run([npm, "ci", "--include=dev", "--no-audit", "--no-fund", "--prefer-offline"], frontend, install_env)
        run([npm, "run", "build"], frontend)


def check_config():
    from dotenv import dotenv_values
    from sqlalchemy.engine import make_url
    from sqlalchemy.exc import ArgumentError

    field = dotenv_values(ROOT / "bdm/backend/.env")
    office = dotenv_values(ROOT / "manager/backend/.env")
    connections = [
        ("bdm/backend/.env", "DATABASE_URL", field.get("DATABASE_URL"), "bdm"),
        ("manager/backend/.env", "DATABASE_URL", office.get("DATABASE_URL"), "manager"),
    ]
    for path, values, key, name in (
        ("bdm/backend/.env", field, "MANAGER_DATABASE_URL", "manager"),
        ("manager/backend/.env", office, "BDM_DATABASE_URL", "bdm"),
    ):
        if values.get(key):
            connections.append((path, key, values[key], name))
    invalid = []
    for path, key, value, name in connections:
        try:
            url = make_url(value or "")
            valid = url.drivername in ("postgres", "postgresql", "postgresql+psycopg") and url.host and url.database == name
        except (ArgumentError, ValueError, TypeError):
            valid = False
        if not valid:
            invalid.append(f"Set {key} in {path} to the PostgreSQL URL for {name}.")
    if invalid:
        raise SystemExit("\n".join(invalid))


def listening(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def ready(port, title):
    connection = HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        connection.request("GET", "/")
        response = connection.getresponse()
        return response.status == 200 and f"<title>{title}</title>".encode() in response.read(16384)
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


def start(existing, env):
    children = {}
    try:
        for role, port, title, _ in APPS:
            if port in existing:
                webbrowser.open(f"http://127.0.0.1:{port}")
                continue
            print(f"Starting {role} on http://127.0.0.1:{port}", flush=True)
            process = subprocess.Popen([python_for(role), "launch.py"], cwd=ROOT / role / "backend", env=env)
            children[role] = process
            deadline = time.monotonic() + 60
            while not ready(port, title):
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise SystemExit(f"The {role} site did not start. Check the messages above.")
                time.sleep(0.25)
        if children:
            print("Both sites are ready. Keep this window open. Press Ctrl+C to stop the sites started here.", flush=True)
            while all(process.poll() is None for process in children.values()):
                time.sleep(0.5)
            raise SystemExit("A site stopped. Check the messages above and run start_intersect.cmd again.")
    except KeyboardInterrupt:
        print("Stopping Intersect...")
    finally:
        for process in children.values():
            if process.poll() is not None:
                continue
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait()


def main(setup):
    existing = set()
    for role, port, title, _ in APPS:
        if listening(port):
            if not ready(port, title):
                raise SystemExit(f"Port {port} is in use. Close the other service before starting {role}.")
            existing.add(port)
    if setup and existing:
        raise SystemExit("Stop the running Intersect sites before setup. Use start_intersect.cmd to reopen them.")
    env = {key: value for key, value in os.environ.items() if key.upper() not in LOCAL_KEYS}
    if len(existing) == len(APPS):
        start(existing, env)
        return
    lock_folder = ROOT / "bdm/backend/.venv"
    if setup:
        lock_folder.mkdir(exist_ok=True)
    with (lock_folder / "intersect.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise SystemExit("Intersect is starting or running in another window. Check that window first.") from None
        prepare_and_start(setup, existing, env)


def prepare_and_start(setup, existing, env):
    if setup:
        install()
    for role, port, _, _ in APPS:
        if port in existing:
            continue
        files = (python_for(role), ROOT / role / "frontend/dist/index.html", ROOT / role / "backend/.env")
        if not all(path.is_file() for path in files):
            raise SystemExit(f"Run initial_intersect.cmd to prepare {role}.")
    run([python_for("bdm"), Path(__file__), "check-config"], ROOT, env)
    if setup:
        run([python_for("bdm"), "-m", "src.modules.outlets.importer", "--if-empty"], ROOT / "bdm/backend", env)
    start(existing, env)


if __name__ == "__main__":
    if sys.argv[1:] == ["check-config"]:
        check_config()
    else:
        main(sys.argv[1:] == ["setup"])
