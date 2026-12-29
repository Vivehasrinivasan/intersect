"""Install and run both Intersect workspaces on Windows."""

import msvcrt
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import webbrowser
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from secrets import token_hex, token_urlsafe

ROOT = Path(__file__).resolve().parents[1]
APPS = (
    ("bdm", 8078, "Intersect · Field sales", "SESSION_SECRET"),
    ("manager", 8079, "Intersect · Manager", "MANAGER_SESSION_SECRET"),
)
LOCAL_KEYS = {
    "DATABASE_URL", "BDM_DATABASE_URL", "MANAGER_DATABASE_URL", "BEATLINE_OFFICE",
    "SESSION_SECRET", "PASSWORD_HASHES", "ALLOW_DROPDOWN_LOGIN", "ALLOW_PASSWORDLESS_LOGIN",
    "MANAGER_SESSION_SECRET", "MANAGER_PASSWORD_HASH", "MANAGER_NAME",
    "SHOP_CARDS", "CSV_DIRECTORY", "CLOSED_MONTH", "STOPS_PER_DAY", "RECOVERY_SHARE",
}
DEFAULT_ENV_TEMPLATES = {
    "bdm": "DATABASE_URL=\nMANAGER_DATABASE_URL=\nSESSION_SECRET=\nCSV_DIRECTORY=../../csvs\n",
    "manager": "DATABASE_URL=\nBDM_DATABASE_URL=\nMANAGER_NAME=Regional Manager\nMANAGER_SESSION_SECRET=\n",
}
REQUIRED_MODULES = (
    "fastapi", "uvicorn", "sqlalchemy", "psycopg", "pydantic_settings",
    "itsdangerous", "tzdata", "certifi", "dotenv",
)
SEED_MARKER = ROOT / "bdm/backend/.venv/db-seeded"


def python_for(role):
    return ROOT / role / "backend/.venv/Scripts/python.exe"


def run(command, folder, env=None):
    if subprocess.run(command, cwd=folder, env=env).returncode:
        raise SystemExit(f"The step for {folder.relative_to(ROOT)} failed. Check the message above and retry.")


def configure_files():
    for role, _, _, secret_key in APPS:
        backend = ROOT / role / "backend"
        env_path = backend / ".env"
        if env_path.is_file():
            continue
        example_path = backend / ".env.example"
        template = example_path.read_text(encoding="utf-8") if example_path.is_file() else DEFAULT_ENV_TEMPLATES[role]
        try:
            with env_path.open("x", encoding="utf-8") as output:
                output.write(template.replace(f"\n{secret_key}=\n", f"\n{secret_key}={token_urlsafe(48)}\n"))
            print(f"Created {role}/backend/.env", flush=True)
        except FileExistsError:
            pass


def python_check(python, code):
    if not python.is_file():
        return False
    try:
        return subprocess.run([python, "-I", "-c", code], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    except OSError:
        return False


def compatible_python(python):
    return python_check(python, "import sys; sys.exit(sys.version_info[:2] != (3, 12))")


def python_ready(role):
    python = python_for(role)
    check = (
        "import importlib.util, sys; "
        f"missing = [m for m in {REQUIRED_MODULES!r} if importlib.util.find_spec(m) is None]; "
        "sys.exit(sys.version_info[:2] != (3, 12) or bool(missing))"
    )
    return python_check(python, check)


def frontend_deps_ready(role):
    return (ROOT / role / "frontend/node_modules/.bin/vite.cmd").is_file()


def frontend_built(role):
    return (ROOT / role / "frontend/dist/index.html").is_file()


def node_tools():
    node = shutil.which("node")
    npm = shutil.which("npm.cmd")
    if not node or not npm:
        raise SystemExit("Install Node.js 20.19+ (20.x) or 22.12+, then try again.")
    version = subprocess.check_output([node, "--version"], text=True).strip()
    major, minor = map(int, version.lstrip("v").split(".")[:2])
    if (major, minor) < (22, 12) and not (major == 20 and minor >= 19):
        raise SystemExit("Intersect setup requires Node.js 20.19+ (20.x) or 22.12+.")
    install_env = os.environ.copy()
    install_env.pop("NODE_ENV", None)
    return npm, install_env


def install(existing=(), force=False):
    configure_files()
    npm = None
    install_env = None
    changed = False
    for role, port, _, _ in APPS:
        if not force and port in existing:
            continue
        backend = ROOT / role / "backend"
        frontend = ROOT / role / "frontend"
        python = python_for(role)
        need_python = force or not python_ready(role)
        need_build = force or not frontend_built(role)
        need_npm_ci = force or (need_build and not frontend_deps_ready(role))
        if not (need_python or need_build or need_npm_ci):
            continue
        changed = True
        print(f"Preparing the {role} workspace...", flush=True)
        if need_python:
            if not compatible_python(python):
                venv = backend / ".venv"
                if python.exists() or (venv / "pyvenv.cfg").exists():
                    # Keep the previous environment available if it used a different Python.
                    venv.rename(backend / f".venv.previous-{token_hex(6)}")
                base_python = getattr(sys, "_base_executable", sys.executable)
                run([base_python, "-m", "venv", ".venv"], backend)
            run([python, "-m", "pip", "--disable-pip-version-check", "install", "-r", "requirements.txt"], backend)
        if need_npm_ci or need_build:
            if npm is None:
                npm, install_env = node_tools()
            if need_npm_ci:
                run([npm, "ci", "--include=dev", "--no-audit", "--no-fund", "--prefer-offline"], frontend, install_env)
            if need_build:
                run([npm, "run", "build"], frontend)
    return changed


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


def stop_sites(children):
    # The launcher owns Ctrl+C. Ask each of its server groups to shut down once.
    running = [process for process in children.values() if process.poll() is None]
    for process in running:
        try:
            process.send_signal(signal.CTRL_BREAK_EVENT)
        except OSError:
            process.terminate()
    deadline = time.monotonic() + 5
    for process in running:
        try:
            process.wait(timeout=max(0, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            process.terminate()
            process.wait()


def start(existing, env):
    children = {}
    stopping = False

    def request_stop(signum, frame):
        nonlocal stopping
        stopping = True

    prior_handler = signal.signal(signal.SIGINT, request_stop)
    try:
        for role, port, title, _ in APPS:
            if stopping:
                return
            if port in existing:
                webbrowser.open(f"http://127.0.0.1:{port}")
                continue
            print(f"Starting {role} on http://127.0.0.1:{port}", flush=True)
            process = subprocess.Popen(
                [python_for(role), "launch.py"], cwd=ROOT / role / "backend", env=env,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
            )
            children[role] = process
            deadline = time.monotonic() + 60
            while not stopping and not ready(port, title):
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise SystemExit(f"The {role} site did not start. Check the messages above.")
                time.sleep(0.25)
        if children and not stopping:
            print("Both sites are ready. Keep this window open. Press Ctrl+C to stop the sites started here.", flush=True)
            while not stopping and all(process.poll() is None for process in children.values()):
                time.sleep(0.5)
            if not stopping:
                raise SystemExit("A site stopped. Check the messages above and run start_intersect.cmd again.")
    finally:
        try:
            if stopping:
                print("Stopping Intersect...", flush=True)
            stop_sites(children)
        finally:
            signal.signal(signal.SIGINT, prior_handler)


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
    lock_folder = ROOT / ".intersect"
    lock_folder.mkdir(parents=True, exist_ok=True)
    with (lock_folder / "intersect.lock").open("a+b") as lock:
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise SystemExit("Intersect is starting or running in another window. Check that window first.") from None
        prepare_and_start(setup, existing, env)


def prepare_and_start(setup, existing, env):
    did_install = install(existing=existing, force=setup)
    run([python_for("bdm"), Path(__file__), "check-config"], ROOT, env)
    if setup or did_install or not SEED_MARKER.is_file():
        run([python_for("bdm"), "-m", "src.modules.outlets.importer", "--if-empty"], ROOT / "bdm/backend", env)
        SEED_MARKER.parent.mkdir(parents=True, exist_ok=True)
        SEED_MARKER.write_text("ok\n", encoding="utf-8")
    start(existing, env)


if __name__ == "__main__":
    if sys.argv[1:] == ["check-config"]:
        check_config()
    else:
        main(sys.argv[1:] == ["setup"])
