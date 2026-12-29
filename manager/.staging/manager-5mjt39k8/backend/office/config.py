"""The manager only needs the field database, never BDM login credentials."""
import os
import sys
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
FIELD = ROOT.parents[1] / "bdm/backend"
if not (ROOT / "src").is_dir():
    sys.path.insert(0, str(FIELD))

from src.shared.startup import ConfigurationError

env = {**dotenv_values(ROOT / ".env"), **os.environ}
NAME = env.get("MANAGER_NAME") or "Regional Manager"
SECRET = env.get("MANAGER_SESSION_SECRET") or ""
PASSWORD = env.get("MANAGER_PASSWORD_HASH") or ""
PASSWORDLESS = (env.get("ALLOW_PASSWORDLESS_LOGIN") or env.get("ALLOW_DROPDOWN_LOGIN") or "").strip().lower() in ("1", "true", "yes", "on")
manager_uri = env.get("DATABASE_URL") or ""
field_uri = env.get("BDM_DATABASE_URL") or dotenv_values(FIELD / ".env").get("DATABASE_URL")
if not manager_uri or not field_uri:
    raise ConfigurationError("Set DATABASE_URL for Manager and BDM_DATABASE_URL for its field data.")
os.environ["MANAGER_DATABASE_URL"] = manager_uri
os.environ["DATABASE_URL"] = field_uri
os.environ["BEATLINE_OFFICE"] = "1"
