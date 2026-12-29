"""Make a clean, independent Vercel project using an allowlist. No credentials or uploads."""
from pathlib import Path
from shutil import copy2, copytree, ignore_patterns
from tempfile import mkdtemp

ROOT = Path(__file__).resolve().parent
FIELD = ROOT.parent / "bdm/backend/src"


def stage():
    directory = ROOT / ".staging"
    directory.mkdir(exist_ok=True)
    target = Path(mkdtemp(dir=directory, prefix="manager-"))
    for name in (".gitignore", "vercel.json", ".vercelignore", "backend/main.py", "backend/requirements.txt",
                 "frontend/tsconfig.json", "frontend/package.json", "frontend/package-lock.json",
                 "frontend/vite.config.ts", "frontend/index.html"):
        (target / name).parent.mkdir(parents=True, exist_ok=True)
        copy2(ROOT / name, target / name)
    for folder in ("frontend/public", "frontend/src", "backend/office"):
        copytree(ROOT / folder, target / folder, ignore=ignore_patterns("__pycache__", ".env*", "*.csv", "*.db*"))
    for file in ("shared/config.py", "shared/database.py", "shared/startup.py", "modules/coordination/store.py",
                 "modules/coordination/cover.py", "modules/planning/service.py", "modules/planning/routes.py",
                 "modules/auth/password.py", "modules/auth/routes.py", "modules/visits/schema.py",
                 "modules/visits/location.py", "modules/visits/live.py"):
        dest = target / "backend/src" / file
        dest.parent.mkdir(parents=True, exist_ok=True)
        copy2(FIELD / file, dest)
    return target


if __name__ == "__main__":
    print(stage())
