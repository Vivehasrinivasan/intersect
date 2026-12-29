import os
import secrets


# Configure imports for pytest without using the workstation's Neon credentials.
os.environ["DATABASE_URL"] = "postgresql://localhost/unused"
os.environ["MANAGER_DATABASE_URL"] = ""
os.environ["SESSION_SECRET"] = secrets.token_urlsafe(48)
os.environ["PASSWORD_HASHES"] = '{"BDM002":"replaced-by-fixture"}'
