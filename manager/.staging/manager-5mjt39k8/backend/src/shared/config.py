import os
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import Field, PrivateAttr, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from .startup import ConfigurationError

ROOT = Path(__file__).resolve().parents[2]
IST = ZoneInfo("Asia/Kolkata")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", hide_input_in_errors=True)
    _pool_local_connections: bool = PrivateAttr(default=False)
    database_url: SecretStr = SecretStr("")
    manager_database_url: SecretStr = SecretStr("")
    session_secret: SecretStr = SecretStr("")
    password_hashes: dict[str, str] = {}
    allow_dropdown_login: bool = False
    shop_cards: dict[str, str] = {}
    csv_directory: Path = Path("../../csvs")
    maps_directory: Path = Path("maps_data")
    closed_month: str = ""
    stops_per_day: int = Field(6, ge=1, le=25)
    recovery_share: float = Field(.2, ge=0, le=1)


settings = Settings(_env_file=None) if os.getenv("BEATLINE_OFFICE") else Settings()
if len(set(settings.shop_cards.values())) != len(settings.shop_cards) or "" in settings.shop_cards.values():
    raise ConfigurationError("Each registered counter in SHOP_CARDS must have a distinct card.")
